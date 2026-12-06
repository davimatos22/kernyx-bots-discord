// Sorteios com o banco de verdade (schema de teste).
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { prisma } from "../../src/database/client.js";
import {
  createGiveaway,
  finishGiveaway,
  parseDuration,
  rerollGiveaway,
  toggleEntry,
} from "../../src/modules/giveaways/giveaway.service.js";
import { addToCart } from "../../src/modules/cart/cart.service.js";
import { checkoutCart } from "../../src/modules/orders/order.service.js";
import { claimPayment, confirmPayment } from "../../src/modules/orders/payment.service.js";
import { createCategory, createProduct, customer, hasDatabase, resetDatabase } from "./helpers.js";

describe("duração do sorteio", () => {
  it("entende minutos, horas e dias", () => {
    expect(parseDuration("30m")).toBe(30);
    expect(parseDuration("2h")).toBe(120);
    expect(parseDuration("1d 12h")).toBe(2160);
    expect(parseDuration("90")).toBe(90);
    expect(parseDuration("2 dias")).toBe(2880);
    expect(parseDuration("amanhã")).toBeNull();
    expect(parseDuration("2h e meia")).toBeNull();
  });
});

describe.skipIf(!hasDatabase)("sorteios (banco)", () => {
  beforeEach(async () => {
    await resetDatabase();
  });
  afterAll(async () => {
    if (hasDatabase) await resetDatabase();
    await prisma.$disconnect();
  });

  const base = { channelId: "100000000000000001", prize: "Plano VIP", winnersCount: 2, minutes: 60, customersOnly: false, createdBy: "admin" };

  it("participar e sair, sorteio sem repetir e novo sorteio sem quem já ganhou", async () => {
    const giveaway = await createGiveaway(base);
    for (const id of ["200000000000000001", "200000000000000002", "200000000000000003"]) {
      expect((await toggleEntry(giveaway.id, id)).joined).toBe(true);
    }
    expect(await toggleEntry(giveaway.id, "200000000000000003")).toEqual({ joined: false, entries: 2 });

    const result = await finishGiveaway(giveaway.id);
    expect(new Set(result!.winners)).toEqual(new Set(["200000000000000001", "200000000000000002"]));
    expect(await finishGiveaway(giveaway.id)).toBeNull(); // encerra uma vez só
    await expect(toggleEntry(giveaway.id, "200000000000000004")).rejects.toThrow(/já acabou/);
    expect((await rerollGiveaway(giveaway.id, 1)).winners).toEqual([]); // não sobrou ninguém
  });

  it("só clientes: quem nunca comprou não entra", async () => {
    const giveaway = await createGiveaway({ ...base, customersOnly: true });
    const who = customer();
    await expect(toggleEntry(giveaway.id, who.discordId)).rejects.toThrow(/só para quem já comprou/);

    const categoryId = (await createCategory()).id;
    const product = await createProduct({ categoryId, stockMode: "UNLIMITED", deliveryType: "TEXT", deliveryContent: "ok" });
    await addToCart(who, product.id, 1);
    const order = await checkoutCart(who);
    await claimPayment(order.id, who.discordId);
    await confirmPayment(order.id, "300000000000000000");
    expect((await toggleEntry(giveaway.id, who.discordId)).joined).toBe(true);
  });
});
