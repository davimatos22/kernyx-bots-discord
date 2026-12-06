// Cargo como produto (entrega "Cargo") com o banco de verdade (schema de teste).
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { prisma } from "../../src/database/client.js";
import { addToCart } from "../../src/modules/cart/cart.service.js";
import { checkoutCart } from "../../src/modules/orders/order.service.js";
import { claimPayment, confirmPayment, refundOrder } from "../../src/modules/orders/payment.service.js";
import {
  listExpiredGrants,
  listPendingGrants,
  markGrantApplied,
  takeGrantsNeedingReminder,
} from "../../src/modules/roles/role-grant.service.js";
import { createCategory, createProduct, customer, hasDatabase, resetDatabase } from "./helpers.js";

const DAY = 86_400_000;
const ROLE_ID = "400000000000000001";

describe.skipIf(!hasDatabase)("cargo como produto (banco)", () => {
  let categoryId: string;

  beforeEach(async () => {
    await resetDatabase();
    categoryId = (await createCategory()).id;
  });
  afterAll(async () => {
    if (hasDatabase) await resetDatabase();
    await prisma.$disconnect();
  });

  async function roleProduct(days: number | null) {
    const product = await createProduct({ categoryId, deliveryType: "ROLE", stockMode: "UNLIMITED" });
    return prisma.product.update({ where: { id: product.id }, data: { deliveryRoleId: ROLE_ID, roleDays: days } });
  }

  async function buyAndConfirm(productId: string, who: ReturnType<typeof customer>, quantity = 1) {
    await addToCart(who, productId, quantity);
    const order = await checkoutCart(who);
    await claimPayment(order.id, who.discordId);
    return confirmPayment(order.id, "300000000000000000");
  }

  async function grantOf(who: ReturnType<typeof customer>) {
    return prisma.roleGrant.findFirstOrThrow({ where: { user: { discordId: who.discordId }, roleId: ROLE_ID } });
  }

  it("pagamento confirmado: pedido entregue e cargo com prazo de dias × quantidade", async () => {
    const product = await roleProduct(30);
    const who = customer();
    const before = Date.now();
    const { order, delivery } = await buyAndConfirm(product.id, who, 2);

    expect(order.status).toBe("DELIVERED");
    expect(delivery.complete).toBe(true);
    const grant = await grantOf(who);
    expect(grant.appliedAt).toBeNull(); // o Discord ainda vai dar o cargo
    expect(grant.expiresAt!.getTime()).toBeGreaterThanOrEqual(before + 60 * DAY);
    expect(grant.expiresAt!.getTime()).toBeLessThan(Date.now() + 60 * DAY + 5_000);
    expect(delivery.lines[0]?.role?.roleId).toBe(ROLE_ID);
    expect((await listPendingGrants()).map((g) => g.id)).toEqual([grant.id]);
  });

  it("renovar soma os dias ao que falta e não pede para dar o cargo de novo", async () => {
    const product = await roleProduct(30);
    const who = customer();
    await buyAndConfirm(product.id, who);
    const first = await grantOf(who);
    await markGrantApplied(first.id);

    await buyAndConfirm(product.id, who);
    const renewed = await grantOf(who);
    expect(renewed.expiresAt!.getTime() - first.expiresAt!.getTime()).toBeGreaterThanOrEqual(30 * DAY - 1_000);
    expect(renewed.appliedAt).not.toBeNull();
    expect(await listPendingGrants()).toEqual([]);
  });

  it("cargo sem prazo fica para sempre; reembolso faz ele vencer", async () => {
    const product = await roleProduct(null);
    const who = customer();
    const { order } = await buyAndConfirm(product.id, who);
    expect((await grantOf(who)).expiresAt).toBeNull();

    await refundOrder(order.id, "300000000000000000", { reason: null, restock: false });
    expect((await grantOf(who)).expiresAt!.getTime()).toBeLessThanOrEqual(Date.now());
    expect((await listExpiredGrants()).length).toBe(1);
  });

  it("reembolso tira só os dias daquele pedido", async () => {
    const product = await roleProduct(30);
    const who = customer();
    await buyAndConfirm(product.id, who);
    const { order } = await buyAndConfirm(product.id, who);
    const twoMonths = (await grantOf(who)).expiresAt!.getTime();

    await refundOrder(order.id, "300000000000000000", { reason: null, restock: false });
    const after = (await grantOf(who)).expiresAt!.getTime();
    expect(twoMonths - after).toBeGreaterThanOrEqual(30 * DAY - 1_000);
    expect(after).toBeGreaterThan(Date.now() + 29 * DAY);
  });

  it("lembrete sai uma vez, perto de vencer, e nunca logo depois da compra", async () => {
    const product = await roleProduct(2);
    const who = customer();
    await buyAndConfirm(product.id, who);
    const grant = await grantOf(who);
    await markGrantApplied(grant.id);

    // Comprou agora: faltam 2 dias, mas o lembrete espera pelo menos 1 dia depois da compra.
    expect(await takeGrantsNeedingReminder()).toEqual([]);

    await prisma.roleGrant.update({ where: { id: grant.id }, data: { renewedAt: new Date(Date.now() - 2 * DAY) } });
    expect((await takeGrantsNeedingReminder()).map((g) => g.id)).toEqual([grant.id]);
    expect(await takeGrantsNeedingReminder()).toEqual([]);
  });
});
