// Dois cliques em "Confirmar e pagar" ao mesmo tempo, do mesmo cliente: antes, as duas transações liam o
// mesmo carrinho cheio e cada uma criava o seu pedido (estoque reservado duas vezes e o cupom de
// "1 por cliente" usado duas vezes). No PC quase nunca acontecia; no servidor do GitHub aconteceu.
// Aqui as duas compras são seguradas no meio (antes de reservar o estoque) até as duas chegarem lá,
// para o cruzamento acontecer sempre.
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";

const gate = vi.hoisted(() => ({ arrived: 0, open: null as null | (() => void), opened: null as null | Promise<void> }));

vi.mock("../../src/modules/stock/stock.service.js", async (original) => {
  const mod = await original<typeof import("../../src/modules/stock/stock.service.js")>();
  return {
    ...mod,
    reserveStock: async (...args: Parameters<typeof mod.reserveStock>) => {
      // Espera a outra compra chegar aqui também (ou 1,5 s, se ela estiver presa esperando a vez).
      gate.arrived += 1;
      if (gate.arrived >= 2) gate.open?.();
      await Promise.race([gate.opened, new Promise((resolve) => setTimeout(resolve, 1_500))]);
      return mod.reserveStock(...args);
    },
  };
});

import { prisma } from "../../src/database/client.js";
import { addToCart, applyCouponToCart } from "../../src/modules/cart/cart.service.js";
import { checkoutCart } from "../../src/modules/orders/order.service.js";
import { createCategory, createProduct, customer, hasDatabase, resetDatabase } from "./helpers.js";

describe.skipIf(!hasDatabase)("checkout ao mesmo tempo", () => {
  beforeEach(async () => {
    await resetDatabase();
    gate.arrived = 0;
    gate.opened = new Promise<void>((resolve) => {
      gate.open = resolve;
    });
  });
  afterAll(async () => {
    await resetDatabase();
    await prisma.$disconnect();
  });

  it("dois cliques em Confirmar ao mesmo tempo: um pedido só, estoque e cupom usados uma vez", async () => {
    const category = await createCategory();
    const product = await createProduct({ categoryId: category.id, priceCents: 5000, deliveryType: "TEXT", deliveryContent: "x", stockMode: "COUNTER", stockCount: 10 });
    const who = customer();
    await addToCart(who, product.id, 1);
    await prisma.coupon.create({ data: { code: "UMAVEZ", type: "PERCENT", value: 10, perUserLimit: 1 } });
    await applyCouponToCart(who, "UMAVEZ");

    const results = await Promise.allSettled([checkoutCart(who), checkoutCart(who)]);

    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    const rejected = results.find((r) => r.status === "rejected") as PromiseRejectedResult | undefined;
    expect(String(rejected?.reason?.message)).toMatch(/carrinho está vazio/i);
    expect(await prisma.order.count()).toBe(1);
    expect((await prisma.coupon.findUniqueOrThrow({ where: { code: "UMAVEZ" } })).usesCount).toBe(1);
    expect((await prisma.product.findUniqueOrThrow({ where: { id: product.id } })).stockCount).toBe(9);
  });
});
