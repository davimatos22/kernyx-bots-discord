// Cupom: quem chuta códigos não descobre quais existem (mesma resposta para inexistente, desativado,
// expirado e esgotado) e é freado depois de 5 erros em 10 minutos. E dois cliques em "Confirmar"
// ao mesmo tempo geram um pedido só (o cupom de "1 por cliente" não é usado duas vezes).
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { prisma } from "../../src/database/client.js";
import { addToCart, applyCouponToCart } from "../../src/modules/cart/cart.service.js";
import { checkoutCart } from "../../src/modules/orders/order.service.js";
import { createCategory, createProduct, customer, hasDatabase, resetDatabase } from "./helpers.js";

describe.skipIf(!hasDatabase)("cupons e checkout", () => {
  beforeEach(async () => {
    await resetDatabase();
  });
  afterAll(async () => {
    await resetDatabase();
    await prisma.$disconnect();
  });

  async function cartWithProduct() {
    const category = await createCategory();
    const product = await createProduct({ categoryId: category.id, priceCents: 5000, deliveryType: "TEXT", deliveryContent: "x", stockMode: "COUNTER", stockCount: 10 });
    const who = customer();
    await addToCart(who, product.id, 1);
    return who;
  }

  it("cupom inexistente, desativado, expirado ou esgotado: a mesma resposta", async () => {
    const who = await cartWithProduct();
    await prisma.coupon.createMany({
      data: [
        { code: "DESLIGADO", type: "PERCENT", value: 10, active: false },
        { code: "VENCIDO", type: "PERCENT", value: 10, expiresAt: new Date(Date.now() - 60_000) },
        { code: "ACABOU", type: "PERCENT", value: 10, maxUses: 1, usesCount: 1 },
      ],
    });
    const messages: string[] = [];
    for (const code of ["NAOEXISTE", "DESLIGADO", "VENCIDO", "ACABOU"]) {
      const error = await applyCouponToCart(who, code).catch((err: Error) => err);
      messages.push((error as Error).message.replace(code, "X"));
    }
    expect(new Set(messages).size).toBe(1);
    expect(messages[0]).toMatch(/não existe ou não vale mais/);
  });

  it("depois de 5 códigos errados em 10 minutos, espera um pouco", async () => {
    const who = await cartWithProduct();
    for (let i = 0; i < 5; i++) await applyCouponToCart(who, `CHUTE${i}`).catch(() => undefined);
    await prisma.coupon.create({ data: { code: "VALE10", type: "PERCENT", value: 10 } });
    await expect(applyCouponToCart(who, "VALE10")).rejects.toThrow(/Muitas tentativas/);
  });

  it("um cupom válido continua funcionando", async () => {
    const who = await cartWithProduct();
    await prisma.coupon.create({ data: { code: "VALE10", type: "PERCENT", value: 10 } });
    expect((await applyCouponToCart(who, "VALE10")).discountCents).toBe(500);
  });

  it("dois cliques em Confirmar ao mesmo tempo: um pedido só", async () => {
    const who = await cartWithProduct();
    await prisma.coupon.create({ data: { code: "UMAVEZ", type: "PERCENT", value: 10, perUserLimit: 1 } });
    await applyCouponToCart(who, "UMAVEZ");
    const results = await Promise.allSettled([checkoutCart(who), checkoutCart(who), checkoutCart(who)]);
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    expect(await prisma.order.count()).toBe(1);
    expect((await prisma.coupon.findUniqueOrThrow({ where: { code: "UMAVEZ" } })).usesCount).toBe(1);
  });
});
