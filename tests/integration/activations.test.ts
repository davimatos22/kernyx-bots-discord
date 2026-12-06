// Ativação dos planos da loja oficial (prazo de até 72 horas) com o banco de verdade (schema de teste).
// Os testes rodam como a central (TENANT_ID=kernyx no vitest.config.ts).
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { prisma } from "../../src/database/client.js";
import {
  activationHistory,
  createActivationForOrder,
  getActivationForOrder,
  hasOpenActivation,
  latestOpenActivationOrderId,
  listOpenActivations,
  activationCounts,
  setActivationGuild,
  setActivationNote,
  setActivationStage,
  takeActivationAlerts,
  takeStartNotice,
} from "../../src/modules/activations/activation.service.js";
import { addToCart } from "../../src/modules/cart/cart.service.js";
import { checkoutCart, closeOrder } from "../../src/modules/orders/order.service.js";
import { claimPayment, confirmPayment, recoverOrder, refundOrder } from "../../src/modules/orders/payment.service.js";
import { updateSettings } from "../../src/modules/settings/settings.service.js";
import { ticketReasonLabel, ticketReasons } from "../../src/modules/tickets/ticket.service.js";
import { createCategory, createProduct, customer, hasDatabase, resetDatabase } from "./helpers.js";

const HOUR = 3_600_000;
const PLAN_ROLE = "400000000000000010";
const VIP_ROLE = "400000000000000011";
const STAFF = "300000000000000000";

describe.skipIf(!hasDatabase)("ativação dos planos (banco)", () => {
  let categoryId: string;

  beforeEach(async () => {
    await resetDatabase();
    categoryId = (await createCategory()).id;
    await updateSettings({ licenseRoleIds: { kex: [PLAN_ROLE], nyx: [] } }, "admin");
  });
  afterAll(async () => {
    if (hasDatabase) await resetDatabase();
    await prisma.$disconnect();
  });

  async function roleProduct(roleId: string) {
    const product = await createProduct({ categoryId, deliveryType: "ROLE", stockMode: "UNLIMITED" });
    return prisma.product.update({ where: { id: product.id }, data: { deliveryRoleId: roleId, roleDays: 30 } });
  }

  async function buy(productId: string, who = customer()) {
    await addToCart(who, productId, 1);
    const order = await checkoutCart(who);
    await claimPayment(order.id, who.discordId);
    return { who, order };
  }

  it("plano pago: o prazo começa na confirmação do pagamento (não na criação do pedido) e vai até 72 horas depois", async () => {
    const plan = await roleProduct(PLAN_ROLE);
    const { order } = await buy(plan.id);
    expect(await getActivationForOrder(order.id)).toBeNull(); // antes de pagar não existe

    const { order: paid } = await confirmPayment(order.id, STAFF);
    const activation = (await getActivationForOrder(order.id))!;
    expect(activation.status).toBe("WAITING");
    expect(activation.startsAt.getTime()).toBe(paid.paidAt!.getTime());
    expect(activation.startsAt.getTime()).toBeGreaterThanOrEqual(order.createdAt.getTime());
    expect(activation.dueAt.getTime() - activation.startsAt.getTime()).toBe(72 * HOUR);
    // O cargo (licença) continua sendo entregue na hora; o pedido não muda de comportamento.
    expect(paid.status).toBe("DELIVERED");
    expect(await hasOpenActivation(order.id)).toBe(true);
    expect((await activationHistory(order.id)).map((h) => h.summary)[0]).toMatch(/prazo de 72 horas/);
  });

  it("produto comum (mesmo um cargo VIP) não abre ativação", async () => {
    const vip = await roleProduct(VIP_ROLE);
    const { order } = await buy(vip.id);
    await confirmPayment(order.id, STAFF);
    expect(await getActivationForOrder(order.id)).toBeNull();
  });

  it("loja de cliente do Kernyx: nunca abre ativação", async () => {
    const plan = await roleProduct(PLAN_ROLE);
    const { order } = await buy(plan.id);
    await prisma.order.update({ where: { id: order.id }, data: { status: "PAID", paidAt: new Date() } });
    const opened = await prisma.$transaction((tx) => createActivationForOrder(tx, order.id, new Date(), false));
    expect(opened).toBe(false);
    expect(await getActivationForOrder(order.id)).toBeNull();
  });

  it("pedido recuperado (cliente pagou depois de expirar): o prazo conta da recuperação", async () => {
    const plan = await roleProduct(PLAN_ROLE);
    const who = customer();
    await addToCart(who, plan.id, 1);
    const order = await checkoutCart(who);
    await closeOrder(order.id, "EXPIRED", { reason: "teste", actorId: "system" });
    const before = Date.now();
    await recoverOrder(order.id, STAFF);
    const activation = (await getActivationForOrder(order.id))!;
    expect(activation.startsAt.getTime()).toBeGreaterThanOrEqual(before);
    expect(activation.dueAt.getTime() - activation.startsAt.getTime()).toBe(72 * HOUR);
  });

  it("a equipe muda as etapas, tudo fica no histórico, e só a equipe conclui", async () => {
    const plan = await roleProduct(PLAN_ROLE);
    const { order } = await buy(plan.id);
    await confirmPayment(order.id, STAFF);

    await setActivationStage(order.id, "IN_PROGRESS", STAFF);
    await expect(setActivationStage(order.id, "IN_PROGRESS", STAFF)).rejects.toThrow(/já está/);
    await setActivationNote(order.id, "aguardando o ID do servidor", STAFF);
    const ready = await setActivationStage(order.id, "READY", STAFF);
    expect(ready.activation.readyAt).not.toBeNull();
    expect(ready.activation.startedAt).not.toBeNull();
    const done = await setActivationStage(order.id, "ACTIVATED", STAFF);
    expect(done.activation.activatedAt).not.toBeNull();
    expect(await hasOpenActivation(order.id)).toBe(false);

    // Reabrir (ativado por engano) volta a contar como em aberto.
    const reopened = await setActivationStage(order.id, "IN_PROGRESS", STAFF);
    expect(reopened.activation.activatedAt).toBeNull();
    expect(await hasOpenActivation(order.id)).toBe(true);

    const history = await activationHistory(order.id);
    expect(history.map((h) => h.summary).join("\n")).toMatch(/Aguardando preparação → 🛠️ Em processamento/);
    expect(history.some((h) => h.summary.includes("aguardando o ID do servidor"))).toBe(true);
    expect(history.filter((h) => h.actorId === STAFF).length).toBeGreaterThanOrEqual(5);
  });

  it("reembolso cancela a ativação ainda não feita (e ela não muda mais)", async () => {
    const plan = await roleProduct(PLAN_ROLE);
    const { order } = await buy(plan.id);
    await confirmPayment(order.id, STAFF);
    await refundOrder(order.id, STAFF, { reason: "desistiu", restock: false });
    const activation = (await getActivationForOrder(order.id))!;
    expect(activation.status).toBe("CANCELLED");
    expect(activation.cancelledAt).not.toBeNull();
    await expect(setActivationStage(order.id, "ACTIVATED", STAFF)).rejects.toThrow(/cancelada/);
  });

  it("alertas: 24 h, 12 h, 3 h e atraso, cada um uma vez, sem nunca concluir sozinho", async () => {
    const plan = await roleProduct(PLAN_ROLE);
    const { order } = await buy(plan.id);
    await confirmPayment(order.id, STAFF);
    const { dueAt } = (await getActivationForOrder(order.id))!;
    const at = (hoursLeft: number) => new Date(dueAt.getTime() - hoursLeft * HOUR);

    expect(await takeActivationAlerts(at(30))).toHaveLength(0);
    expect((await takeActivationAlerts(at(23))).map((a) => a.key)).toEqual(["24h"]);
    expect(await takeActivationAlerts(at(23))).toHaveLength(0);
    expect((await takeActivationAlerts(at(11))).map((a) => a.key)).toEqual(["12h"]);
    expect((await takeActivationAlerts(at(2))).map((a) => a.key)).toEqual(["3h"]);
    expect((await takeActivationAlerts(at(-0.1))).map((a) => a.key)).toEqual(["atraso"]);
    expect(await takeActivationAlerts(at(-10))).toHaveLength(0);

    const after = (await getActivationForOrder(order.id))!;
    expect(after.status).toBe("WAITING"); // o prazo vencido não muda a etapa
    expect(await activationCounts(at(-1))).toEqual({ open: 1, late: 1 });
    expect((await listOpenActivations()).map((a) => a.order.code)).toEqual([order.code]);
    expect((await activationHistory(order.id)).some((h) => /passou do prazo/.test(h.summary))).toBe(true);
  });

  it("aviso de início sai uma vez só (reenviar a entrega não repete)", async () => {
    const plan = await roleProduct(PLAN_ROLE);
    const { order } = await buy(plan.id);
    await confirmPayment(order.id, STAFF);
    expect(await takeStartNotice(order.id)).toBe(true);
    expect(await takeStartNotice(order.id)).toBe(false);
  });

  it("cliente informa o servidor: valida o ID, só o dono, registra a troca e avisa uma vez", async () => {
    const plan = await roleProduct(PLAN_ROLE);
    const { who, order } = await buy(plan.id);
    await confirmPayment(order.id, STAFF);
    const OFFICIAL = "100000000000000001";
    const GUILD = "500000000000000001";

    await expect(setActivationGuild(order.id, "meu servidor", who.discordId)).rejects.toThrow(/17 a 20 números/);
    await expect(setActivationGuild(order.id, OFFICIAL, who.discordId, OFFICIAL)).rejects.toThrow(/servidor do Kernyx/);
    await expect(setActivationGuild(order.id, GUILD, customer().discordId)).rejects.toThrow(/não é seu/);

    const first = await setActivationGuild(order.id, ` ${GUILD} `, who.discordId, OFFICIAL);
    expect(first.changed).toBe(true);
    expect(first.previous).toBeNull();
    expect(first.activation.guildId).toBe(GUILD);
    expect(first.activation.guildInformedAt).toBeInstanceOf(Date);
    expect((await setActivationGuild(order.id, GUILD, who.discordId)).changed).toBe(false); // mesmo ID: não avisa de novo

    const swap = await setActivationGuild(order.id, "500000000000000002", who.discordId);
    expect(swap.previous).toBe(GUILD);
    const history = (await activationHistory(order.id)).map((h) => h.summary);
    expect(history.some((h) => h.includes("informou o servidor"))).toBe(true);
    expect(history.some((h) => h.includes(`${GUILD} → 500000000000000002`))).toBe(true);
    // O servidor não muda a etapa nem o prazo.
    expect(swap.activation.status).toBe("WAITING");

    // Depois de ativado, a troca é com a equipe.
    await setActivationStage(order.id, "ACTIVATED", STAFF);
    await expect(setActivationGuild(order.id, GUILD, who.discordId)).rejects.toThrow(/já foi ativado/);
  });

  it("renovação: a nova ativação já vem com o servidor da anterior (o cliente pode trocar)", async () => {
    const plan = await roleProduct(PLAN_ROLE);
    const who = customer();
    const { order: first } = await buy(plan.id, who);
    await confirmPayment(first.id, STAFF);
    await setActivationGuild(first.id, "500000000000000003", who.discordId);
    await setActivationStage(first.id, "ACTIVATED", STAFF);

    const { order: renewal } = await buy(plan.id, who);
    await confirmPayment(renewal.id, STAFF);
    const activation = (await getActivationForOrder(renewal.id))!;
    expect(activation.guildId).toBe("500000000000000003");
    expect(activation.guildInformedAt).toBeNull(); // veio da anterior, não foi informado agora
    expect((await activationHistory(renewal.id))[0]!.summary).toContain("Servidor da ativação anterior");

    // Outro cliente não herda nada.
    const { order: other } = await buy(plan.id);
    await confirmPayment(other.id, STAFF);
    expect((await getActivationForOrder(other.id))!.guildId).toBeNull();
  });

  it("ticket de ativação: só na loja oficial, ligado ao plano em ativação do cliente", async () => {
    expect(ticketReasons(true)[0]!.value).toBe("activation");
    expect(ticketReasons(false).some((r) => r.value === "activation")).toBe(false);
    expect(ticketReasonLabel("activation")).toBe("🚀 Ativação do plano");

    const plan = await roleProduct(PLAN_ROLE);
    const { who, order } = await buy(plan.id);
    expect(await latestOpenActivationOrderId(who.discordId)).toBeNull(); // ainda não pagou
    await confirmPayment(order.id, STAFF);
    expect(await latestOpenActivationOrderId(who.discordId)).toBe(order.id);
    await setActivationStage(order.id, "ACTIVATED", STAFF);
    expect(await latestOpenActivationOrderId(who.discordId)).toBeNull();
  });
});
