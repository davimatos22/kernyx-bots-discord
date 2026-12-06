// Fluxos de compra com o banco de verdade (schema de teste).
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { prisma } from "../../src/database/client.js";
import { addToCart, applyCouponToCart, getCartView } from "../../src/modules/cart/cart.service.js";
import { createCoupon } from "../../src/modules/coupons/coupon.service.js";
import { cancelOrderByCustomer, checkoutCart } from "../../src/modules/orders/order.service.js";
import {
  claimPayment,
  confirmPayment,
  expireOverdueOrders,
  failStalePaymentClaims,
  getOrderDelivery,
  markOrderDelivered,
  recoverOrder,
  refundOrder,
  rejectPayment,
  takeOrdersNeedingReminder,
  takeOrdersNeedingStaffAlert,
} from "../../src/modules/orders/payment.service.js";
import { saveProductFile, setDeliveryContent, setProductActive } from "../../src/modules/products/product.service.js";
import { createReview, getStoreRating, hideReview } from "../../src/modules/reviews/review.service.js";
import { getStoreStats } from "../../src/modules/stats/stats.service.js";
import { blockUser } from "../../src/modules/users/user.service.js";
import { createCategory, createProduct, customer, hasDatabase, resetDatabase, stockOf } from "./helpers.js";

describe.skipIf(!hasDatabase)("pedidos, pagamento e entrega (banco)", () => {
  let categoryId: string;

  beforeEach(async () => {
    await resetDatabase();
    categoryId = (await createCategory()).id;
  });
  afterAll(async () => {
    if (hasDatabase) await resetDatabase();
    await prisma.$disconnect();
  });

  async function buy(productId: string, quantity = 1, who = customer()) {
    await addToCart(who, productId, quantity);
    return { order: await checkoutCart(who), who };
  }

  it("reserva o estoque no pedido e devolve ao cancelar", async () => {
    const product = await createProduct({ categoryId, stockCount: 5 });
    const { order, who } = await buy(product.id, 2);
    expect(await stockOf(product.id)).toBe(3);
    await cancelOrderByCustomer(order.id, who.discordId);
    expect(await stockOf(product.id)).toBe(5);
  });

  it("nunca vende além do estoque, mesmo com compras ao mesmo tempo", async () => {
    const product = await createProduct({ categoryId, stockCount: 3 });
    const buyers = Array.from({ length: 8 }, () => customer("rapido"));
    for (const who of buyers) await addToCart(who, product.id, 1);
    const results = await Promise.allSettled(buyers.map((who) => checkoutCart(who)));
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(3);
    expect(await stockOf(product.id)).toBe(0);
  });

  it("entrega chaves diferentes para cada unidade", async () => {
    const product = await createProduct({ categoryId, deliveryType: "KEY", stockMode: "ITEMS", keys: ["A", "B", "C"] });
    const { order, who } = await buy(product.id, 2);
    await claimPayment(order.id, who.discordId, { payerName: "Fulano" });
    const { order: paid, delivery } = await confirmPayment(order.id, "staff");
    expect(paid.status).toBe("DELIVERED");
    expect([...delivery.lines[0]!.contents].sort()).toEqual(["A", "B"]);
    expect(await prisma.stockItem.count({ where: { productId: product.id, status: "AVAILABLE" } })).toBe(1);
    expect(await prisma.stockItem.count({ where: { productId: product.id, status: "SOLD" } })).toBe(2);
  });

  it("guarda o texto entregue no momento da venda", async () => {
    const product = await createProduct({ categoryId, deliveryType: "TEXT", deliveryContent: "versão 1", stockMode: "UNLIMITED" });
    const { order, who } = await buy(product.id);
    await claimPayment(order.id, who.discordId);
    await confirmPayment(order.id, "staff");
    await setDeliveryContent(product.id, "versão 2", "admin");
    expect((await getOrderDelivery(order.id)).lines[0]!.contents).toEqual(["versão 1"]);
  });

  it("entrega por arquivo: quem já comprou continua com o arquivo da época", async () => {
    const product = await createProduct({ categoryId, deliveryType: "FILE", stockMode: "UNLIMITED" });
    await prisma.product.update({ where: { id: product.id }, data: { active: false } });
    await expect(setProductActive(product.id, true, "admin")).rejects.toThrow(/arquivo/);
    await saveProductFile(product.id, { name: "guia-v1.pdf", contentType: "application/pdf", data: Buffer.from("v1") }, "admin");
    await setProductActive(product.id, true, "admin");

    const { order, who } = await buy(product.id);
    await claimPayment(order.id, who.discordId);
    const { order: paid } = await confirmPayment(order.id, "staff");
    expect(paid.status).toBe("DELIVERED");
    await saveProductFile(product.id, { name: "guia-v2.pdf", contentType: "application/pdf", data: Buffer.from("v2") }, "admin");
    expect((await getOrderDelivery(order.id)).lines[0]!.files[0]!.name).toBe("guia-v1.pdf");
  });

  it("recusa devolve o estoque; recuperar reserva de novo e entrega", async () => {
    const product = await createProduct({ categoryId, stockCount: 1, deliveryType: "TEXT", deliveryContent: "segredo" });
    const { order, who } = await buy(product.id);
    await claimPayment(order.id, who.discordId);
    await rejectPayment(order.id, "staff");
    expect(await stockOf(product.id)).toBe(1);

    const { order: recovered, delivery } = await recoverOrder(order.id, "staff");
    expect(recovered.status).toBe("DELIVERED");
    expect(delivery.lines[0]!.contents).toEqual(["segredo"]);
    expect(await stockOf(product.id)).toBe(0);
  });

  it("não recupera um pedido se o estoque acabou nesse meio tempo", async () => {
    const product = await createProduct({ categoryId, stockCount: 1 });
    const { order, who } = await buy(product.id);
    await cancelOrderByCustomer(order.id, who.discordId);
    await buy(product.id); // outro cliente levou a última unidade
    await expect(recoverOrder(order.id, "staff")).rejects.toThrow(/estoque/);
  });

  it("reembolso pode devolver ao estoque e sai do faturamento", async () => {
    const product = await createProduct({ categoryId, stockCount: 5, priceCents: 2500 });
    const { order, who } = await buy(product.id, 2);
    await claimPayment(order.id, who.discordId);
    await confirmPayment(order.id, "staff");
    expect((await getStoreStats("today")).revenueCents).toBe(5000);

    const { restocked } = await refundOrder(order.id, "staff", { reason: "desistiu", restock: true });
    expect(restocked).toBe(2);
    expect(await stockOf(product.id)).toBe(5);
    expect((await getStoreStats("today")).revenueCents).toBe(0);
  });

  it("cupom: desconto, um uso por cliente e uso devolvido ao cancelar", async () => {
    const product = await createProduct({ categoryId, priceCents: 2000 });
    await createCoupon({ code: "DEZ", type: "PERCENT", value: 10, maxUses: 5 }, "admin");
    const who = customer();
    await addToCart(who, product.id, 1);
    await applyCouponToCart(who, "dez");
    expect((await getCartView(who)).totalCents).toBe(1800);
    const order = await checkoutCart(who);
    expect(order.totalCents).toBe(1800);

    await addToCart(who, product.id, 1);
    await expect(applyCouponToCart(who, "DEZ")).rejects.toThrow(/já usou/);

    await cancelOrderByCustomer(order.id, who.discordId);
    expect((await prisma.coupon.findUniqueOrThrow({ where: { code: "DEZ" } })).usesCount).toBe(0);
  });

  it("cupom com limite total não passa do limite com compras ao mesmo tempo", async () => {
    const product = await createProduct({ categoryId, stockCount: 50 });
    await createCoupon({ code: "SO2", type: "FIXED", value: 100, maxUses: 2, perUserLimit: null }, "admin");
    const buyers = Array.from({ length: 6 }, () => customer("cupom"));
    for (const who of buyers) {
      await addToCart(who, product.id, 1);
      await applyCouponToCart(who, "SO2");
    }
    const results = await Promise.allSettled(buyers.map((who) => checkoutCart(who)));
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(2);
    expect((await prisma.coupon.findUniqueOrThrow({ where: { code: "SO2" } })).usesCount).toBe(2);
  });

  it("cliente bloqueado não finaliza compras", async () => {
    const product = await createProduct({ categoryId });
    const who = customer();
    await blockUser(who, "teste", "admin");
    await addToCart(who, product.id, 1);
    await expect(checkoutCart(who)).rejects.toThrow(/impedida/);
  });

  it("lembrete, expiração, alerta à equipe e encerramento por falta de conferência", async () => {
    const product = await createProduct({ categoryId, stockCount: 10 });

    const { order: late } = await buy(product.id);
    await prisma.order.update({ where: { id: late.id }, data: { expiresAt: new Date(Date.now() + 60_000) } });
    expect((await takeOrdersNeedingReminder()).map((o) => o.id)).toContain(late.id);
    expect(await takeOrdersNeedingReminder()).toHaveLength(0);

    await prisma.order.update({ where: { id: late.id }, data: { expiresAt: new Date(Date.now() - 1000) } });
    expect((await expireOverdueOrders()).map((o) => o.code)).toContain(late.code);

    const { order: claimed, who } = await buy(product.id);
    await claimPayment(claimed.id, who.discordId);
    await prisma.order.update({ where: { id: claimed.id }, data: { paymentClaimedAt: new Date(Date.now() - 3 * 86_400_000) } });
    expect((await takeOrdersNeedingStaffAlert()).map((o) => o.id)).toContain(claimed.id);
    expect(await takeOrdersNeedingStaffAlert()).toHaveLength(0);
    expect((await failStalePaymentClaims()).map((o) => o.code)).toContain(claimed.code);
    expect(await stockOf(product.id)).toBe(10);
  });

  it("avaliações: uma por pedido e ocultar tira da média", async () => {
    const product = await createProduct({ categoryId });
    const { order, who } = await buy(product.id);
    await claimPayment(order.id, who.discordId);
    await confirmPayment(order.id, "staff");
    await markOrderDelivered(order.id, "staff");

    const review = await createReview(order.id, who.discordId, { rating: 4, comment: "bom" });
    await expect(createReview(order.id, who.discordId, { rating: 5, comment: null })).rejects.toThrow(/já avaliou/);
    expect(await getStoreRating()).toEqual({ average: 4, count: 1 });
    await hideReview(review.id, "staff");
    expect((await getStoreRating()).count).toBe(0);
  });
});
