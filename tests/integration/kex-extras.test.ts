// Aviso de reposição, carrinho esquecido e ranking, com o banco de verdade (schema de teste).
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { prisma } from "../../src/database/client.js";
import { takeAbandonedCarts } from "../../src/modules/cart/cart-reminder.service.js";
import { addToCart } from "../../src/modules/cart/cart.service.js";
import { checkoutCart } from "../../src/modules/orders/order.service.js";
import { claimPayment, confirmPayment } from "../../src/modules/orders/payment.service.js";
import {
  endExpiredPromos,
  listShopProducts,
  listVariants,
  setProductPromo,
  setProductVariants,
} from "../../src/modules/products/product.service.js";
import { takeStockAlerts, toggleStockAlert } from "../../src/modules/products/stock-alert.service.js";
import { getStoreHighlights, getTopBuyers } from "../../src/modules/stats/stats.service.js";
import { createCategory, createProduct, customer, hasDatabase, resetDatabase } from "./helpers.js";

const HOUR = 3_600_000;

describe.skipIf(!hasDatabase)("extras do Kex (banco)", () => {
  let categoryId: string;

  beforeEach(async () => {
    await resetDatabase();
    categoryId = (await createCategory()).id;
  });
  afterAll(async () => {
    if (hasDatabase) await resetDatabase();
    await prisma.$disconnect();
  });

  it("me avisa quando voltar: liga, desliga e entrega a lista uma vez", async () => {
    const product = await createProduct({ categoryId, stockCount: 0 });
    expect(await toggleStockAlert("200000000000000001", product.id)).toBe(true);
    expect(await toggleStockAlert("200000000000000002", product.id)).toBe(true);
    expect(await toggleStockAlert("200000000000000002", product.id)).toBe(false);
    expect(await takeStockAlerts(product.id)).toEqual(["200000000000000001"]);
    expect(await takeStockAlerts(product.id)).toEqual([]);
  });

  it("carrinho esquecido: lembra uma vez, e de novo só se o carrinho mudar", async () => {
    const product = await createProduct({ categoryId, stockMode: "UNLIMITED", priceCents: 1500 });
    const who = customer();
    await addToCart(who, product.id, 2);
    expect(await takeAbandonedCarts(2)).toEqual([]); // acabou de mexer

    await prisma.cartItem.updateMany({ data: { updatedAt: new Date(Date.now() - 3 * HOUR) } });
    const [reminder] = await takeAbandonedCarts(2);
    expect(reminder).toMatchObject({ discordId: who.discordId, totalCents: 3000 });
    expect(await takeAbandonedCarts(2)).toEqual([]);

    // O lembrete saiu há 2h; 1h atrás a pessoa mexeu no carrinho e sumiu de novo: lembra outra vez.
    await addToCart(who, product.id, 1);
    await prisma.cart.updateMany({ data: { reminderSentAt: new Date(Date.now() - 2 * HOUR) } });
    await prisma.cartItem.updateMany({ data: { updatedAt: new Date(Date.now() - 1 * HOUR) } });
    expect((await takeAbandonedCarts(0.5)).length).toBe(1);
    expect(await takeAbandonedCarts(0)).toEqual([]);
  });

  it("carrinho de quem já tem pedido esperando o PIX não recebe lembrete", async () => {
    const product = await createProduct({ categoryId, stockMode: "UNLIMITED" });
    const who = customer();
    await addToCart(who, product.id, 1);
    await checkoutCart(who);
    await addToCart(who, product.id, 1);
    await prisma.cartItem.updateMany({ data: { updatedAt: new Date(Date.now() - 5 * HOUR) } });
    expect(await takeAbandonedCarts(2)).toEqual([]);
  });

  it("promoção relâmpago: o pedido usa o preço da promoção e ele volta ao normal no fim", async () => {
    const product = await createProduct({ categoryId, stockMode: "UNLIMITED", priceCents: 3000 });
    await expect(setProductPromo(product.id, { priceCents: 3000, hours: 1 }, "admin")).rejects.toThrow(/menor que o preço normal/);
    await setProductPromo(product.id, { priceCents: 1990, hours: 2 }, "admin");
    const who = customer();
    await addToCart(who, product.id, 2);
    const order = await checkoutCart(who);
    expect(order.totalCents).toBe(3980);

    // O painel ("mais vendidos") e o lembrete de carrinho mostram o preço da promoção.
    await claimPayment(order.id, who.discordId);
    await confirmPayment(order.id, "300000000000000000");
    expect((await getStoreHighlights()).bestSellers).toEqual([{ id: product.id, name: product.name, priceCents: 1990, sold: 2 }]);
    const late = customer("atrasado");
    await addToCart(late, product.id, 1);
    await prisma.cartItem.updateMany({ where: { cart: { user: { discordId: late.discordId } } }, data: { updatedAt: new Date(Date.now() - 3 * HOUR) } });
    expect((await takeAbandonedCarts(2))[0]?.totalCents).toBe(1990);

    expect(await endExpiredPromos()).toBe(0);
    await prisma.product.update({ where: { id: product.id }, data: { promoEndsAt: new Date(Date.now() - 1000) } });
    expect(await endExpiredPromos()).toBe(1);
    const after = await prisma.product.findUniqueOrThrow({ where: { id: product.id } });
    expect([after.promoPriceCents, after.promoEndsAt]).toEqual([null, null]);
  });

  it("variações: aparecem como opção do principal e somem soltas da vitrine", async () => {
    const vip30 = await createProduct({ categoryId, stockMode: "UNLIMITED", priceCents: 1990 });
    const vip90 = await createProduct({ categoryId, stockMode: "UNLIMITED", priceCents: 4990 });
    const vip365 = await createProduct({ categoryId, stockMode: "UNLIMITED", priceCents: 14990 });
    await setProductVariants(vip30.id, [vip365.id, vip90.id], "admin");

    expect((await listVariants(vip30.id)).map((p) => p.id)).toEqual([vip90.id, vip365.id]);
    expect((await listShopProducts(categoryId, 0)).products.map((p) => p.id)).toEqual([vip30.id]);
    // Uma variação não pode ter as próprias variações.
    await expect(setProductVariants(vip90.id, [vip365.id], "admin")).rejects.toThrow(/já é uma variação/);

    await setProductVariants(vip30.id, [vip90.id], "admin");
    expect((await listVariants(vip30.id)).map((p) => p.id)).toEqual([vip90.id]);
    expect((await listShopProducts(categoryId, 0)).total).toBe(2);
  });

  it("ranking: mais pedidos pagos primeiro, sem contar pedidos não pagos", async () => {
    const product = await createProduct({ categoryId, stockMode: "UNLIMITED", deliveryType: "TEXT", deliveryContent: "ok" });
    const ana = customer("ana");
    const bia = customer("bia");
    for (const [who, times] of [[ana, 1], [bia, 2]] as const) {
      for (let n = 0; n < times; n++) {
        await addToCart(who, product.id, 1);
        const order = await checkoutCart(who);
        await claimPayment(order.id, who.discordId);
        await confirmPayment(order.id, "300000000000000000");
      }
    }
    await addToCart(customer("cris"), product.id, 1);
    const top = await getTopBuyers(30);
    expect(top.map((t) => [t.username, t.orders])).toEqual([
      [bia.username, 2],
      [ana.username, 1],
    ]);
  });
});
