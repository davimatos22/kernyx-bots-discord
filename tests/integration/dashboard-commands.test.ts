// Fila do painel, lado do bot (Discord simulado): o bot executa a mesma ação dos botões, uma vez só;
// confere de novo a permissão com o membro no servidor; ninguém decide o próprio pedido; dinheiro do
// Mercado Pago só admin; comando vencido não roda; reembolso não acontece duas vezes.
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

vi.hoisted(() => {
  process.env.MODULES = "loja";
});

import { env } from "../../src/config/env.js";
import { prisma } from "../../src/database/client.js";
import { runDashboardCommand, sweepDashboardCommands } from "../../src/discord/dashboard-commands.js";
import { logger } from "../../src/lib/logger.js";
import { addToCart } from "../../src/modules/cart/cart.service.js";
import { enqueueCommand, finishCommand, listPendingCommandIds } from "../../src/modules/dashboard-commands/command.service.js";
import { checkoutCart } from "../../src/modules/orders/order.service.js";
import { claimPayment } from "../../src/modules/orders/payment.service.js";
import { clearSettingsCache, updateSettings } from "../../src/modules/settings/settings.service.js";
import { FakeDiscord } from "../fixtures/fake-discord.js";
import { createCategory, createProduct, hasDatabase, resetDatabase } from "./helpers.js";

type Json = Record<string, unknown>;

describe.skipIf(!hasDatabase)("fila do painel: execução no bot", () => {
  let fake: FakeDiscord;
  let seq = 0;

  beforeAll(() => {
    vi.spyOn(logger, "warn").mockImplementation((() => undefined) as never);
  });
  beforeEach(async () => {
    await resetDatabase();
    clearSettingsCache();
    fake = new FakeDiscord({ guildId: env.DISCORD_GUILD_ID, botId: env.DISCORD_CLIENT_ID });
    fake.createClient();
    await updateSettings({ supportRoleId: fake.staffRoleId, logChannelId: fake.channelByName("equipe")!.id as string }, "teste");
  });
  afterAll(async () => {
    vi.restoreAllMocks();
    await resetDatabase();
    await prisma.$disconnect();
  });

  /** Pedido com "Já paguei" clicado, de quem comprou. */
  async function claimedOrder(buyerId = fake.customerId, product?: { stockMode?: "COUNTER" | "UNLIMITED"; stockCount?: number }) {
    const category = await createCategory();
    const p = await createProduct({ categoryId: category.id, deliveryType: "TEXT", deliveryContent: "CONTEUDO-ENTREGUE", stockMode: product?.stockMode ?? "UNLIMITED", stockCount: product?.stockCount });
    const buyer = { discordId: buyerId, username: fake.users.get(buyerId)!.username as string };
    await addToCart(buyer, p.id, 1);
    const order = await checkoutCart(buyer);
    await claimPayment(order.id, buyerId);
    return { order, product: p };
  }

  async function command(type: Parameters<typeof enqueueCommand>[0]["type"], payload: Json, requestedBy: string) {
    seq += 1;
    const { command } = await enqueueCommand({ type, payload: payload as never, requestedBy, requestKey: `teste-${seq}` });
    return command.id;
  }

  const result = (id: string) => prisma.dashboardCommand.findUniqueOrThrow({ where: { id } });
  const dmsTo = (discordId: string) => [...fake.messages.values()].filter((m) => (m as { dmOf?: string }).dmOf === discordId);

  it("confirmar pagamento pela fila: entrega uma vez, avisa a equipe e não repete", async () => {
    const { order } = await claimedOrder();
    const id = await command("order.approve", { orderId: order.id }, fake.staffId);
    await runDashboardCommand(fake.client, id);
    const done = await result(id);
    expect(done.status).toBe("DONE");
    expect(done.message).toMatch(/confirmado e entregue/);
    expect((await prisma.order.findUniqueOrThrow({ where: { id: order.id } })).status).toBe("DELIVERED");
    const dms = dmsTo(fake.customerId).length;
    expect(dms).toBeGreaterThan(0);
    const staffChannel = fake.channelByName("equipe")!.id as string;
    expect(JSON.stringify([...fake.messages.values()].filter((m) => m.channel_id === staffChannel))).toContain("Pelo painel web");

    // O mesmo comando de novo: nada acontece. Outro comando igual: recusado, sem entregar de novo.
    await runDashboardCommand(fake.client, id);
    const again = await command("order.approve", { orderId: order.id }, fake.staffId);
    await runDashboardCommand(fake.client, again);
    expect((await result(again)).status).toBe("FAILED");
    expect(dmsTo(fake.customerId).length).toBe(dms);
  });

  it("ninguém decide o próprio pedido: atendente que comprou não confirma o próprio pagamento", async () => {
    const { order } = await claimedOrder(fake.staffId);
    const id = await command("order.approve", { orderId: order.id }, fake.staffId);
    await runDashboardCommand(fake.client, id);
    const done = await result(id);
    expect(done.status).toBe("FAILED");
    expect(done.message).toMatch(/pedido é seu/);
    expect((await prisma.order.findUniqueOrThrow({ where: { id: order.id } })).status).toBe("WAITING_PAYMENT");
  });

  it("o bot confere de novo: quem perdeu o cargo depois de pedir é recusado", async () => {
    const { order } = await claimedOrder();
    const id = await command("order.approve", { orderId: order.id }, fake.staffId);
    fake.members.get(fake.staffId)!.roles = [];
    await runDashboardCommand(fake.client, id);
    expect((await result(id)).status).toBe("FAILED");
    expect((await result(id)).message).toMatch(/Só a equipe/);
    expect((await prisma.order.findUniqueOrThrow({ where: { id: order.id } })).status).toBe("WAITING_PAYMENT");
  });

  it("comando vencido não roda (o bot estava desligado) e vira EXPIRED", async () => {
    const { order } = await claimedOrder();
    const id = await command("order.approve", { orderId: order.id }, fake.staffId);
    await prisma.dashboardCommand.update({ where: { id }, data: { expiresAt: new Date(Date.now() - 1000) } });
    await runDashboardCommand(fake.client, id);
    await sweepDashboardCommands(fake.client);
    expect((await result(id)).status).toBe("EXPIRED");
    expect((await prisma.order.findUniqueOrThrow({ where: { id: order.id } })).status).toBe("WAITING_PAYMENT");
  });

  it("reembolso pela fila devolve ao estoque uma vez; o segundo pedido de reembolso é recusado", async () => {
    const { order, product } = await claimedOrder(fake.customerId, { stockMode: "COUNTER", stockCount: 5 });
    await runDashboardCommand(fake.client, await command("order.approve", { orderId: order.id }, fake.staffId));
    expect((await prisma.product.findUniqueOrThrow({ where: { id: product.id } })).stockCount).toBe(4);

    const first = await command("order.refund", { orderId: order.id, reason: "teste", restock: true }, fake.ownerId);
    await runDashboardCommand(fake.client, first);
    expect((await result(first)).status).toBe("DONE");
    expect((await prisma.order.findUniqueOrThrow({ where: { id: order.id } })).status).toBe("REFUNDED");
    expect((await prisma.product.findUniqueOrThrow({ where: { id: product.id } })).stockCount).toBe(5);

    const second = await command("order.refund", { orderId: order.id, reason: "de novo", restock: true }, fake.ownerId);
    await runDashboardCommand(fake.client, second);
    expect((await result(second)).status).toBe("FAILED");
    expect((await prisma.product.findUniqueOrThrow({ where: { id: product.id } })).stockCount).toBe(5);
  });

  it("reembolso é só do admin, e dinheiro do Mercado Pago também", async () => {
    const { order } = await claimedOrder();
    await runDashboardCommand(fake.client, await command("order.approve", { orderId: order.id }, fake.staffId));
    const byStaff = await command("order.refund", { orderId: order.id, restock: false }, fake.staffId);
    await runDashboardCommand(fake.client, byStaff);
    expect((await result(byStaff)).status).toBe("FAILED");
    expect((await result(byStaff)).message).toMatch(/administradores/);

    await prisma.order.update({ where: { id: order.id }, data: { status: "EXPIRED", paymentMethod: "MERCADO_PAGO" } });
    const recover = await command("order.recover", { orderId: order.id }, fake.staffId);
    await runDashboardCommand(fake.client, recover);
    expect((await result(recover)).message).toMatch(/Mercado Pago são só para administradores/);
    expect((await prisma.order.findUniqueOrThrow({ where: { id: order.id } })).status).toBe("EXPIRED");
  });

  it("tickets, clientes e avaliações pela fila", async () => {
    const { order } = await claimedOrder();
    const ticket = await prisma.ticket.create({ data: { userId: order.userId, orderId: order.id, reason: "payment" } });
    const claim = await command("ticket.claim", { ticketId: ticket.id }, fake.staffId);
    await runDashboardCommand(fake.client, claim);
    expect((await result(claim)).status).toBe("DONE");
    expect((await prisma.ticket.findUniqueOrThrow({ where: { id: ticket.id } })).claimedBy).toBe(fake.staffId);

    const block = await command("customer.block", { discordId: fake.customerId, reason: "golpe" }, fake.staffId);
    await runDashboardCommand(fake.client, block);
    expect((await result(block)).status).toBe("DONE");
    expect((await prisma.user.findUniqueOrThrow({ where: { discordId: fake.customerId } })).blockedAt).not.toBeNull();

    const review = await prisma.review.create({ data: { orderId: order.id, userId: order.userId, rating: 1, comment: "spam" } });
    const hide = await command("review.hide", { reviewId: review.id }, fake.staffId);
    await runDashboardCommand(fake.client, hide);
    expect((await prisma.review.findUniqueOrThrow({ where: { id: review.id } })).hidden).toBe(true);

    const close = await command("ticket.close", { ticketId: ticket.id }, fake.staffId);
    await runDashboardCommand(fake.client, close);
    expect((await result(close)).status).toBe("DONE");
    expect((await prisma.ticket.findUniqueOrThrow({ where: { id: ticket.id } })).status).toBe("CLOSED");
  });

  it("um comando que travou no meio (o bot caiu) não é repetido sozinho", async () => {
    const { order } = await claimedOrder();
    const id = await command("order.approve", { orderId: order.id }, fake.staffId);
    await prisma.dashboardCommand.update({ where: { id }, data: { status: "RUNNING", startedAt: new Date(Date.now() - 10 * 60_000) } });
    await sweepDashboardCommands(fake.client);
    const stuck = await result(id);
    expect(stuck.status).toBe("FAILED");
    expect(stuck.message).toMatch(/Confira/);
    expect((await prisma.order.findUniqueOrThrow({ where: { id: order.id } })).status).toBe("WAITING_PAYMENT");

    // A ação demorou, mas terminou depois: vale o resultado de verdade (não fica "parou no meio").
    await finishCommand(id, { status: "DONE", message: "Pagamento confirmado e entregue." });
    expect(await result(id)).toMatchObject({ status: "DONE", message: "Pagamento confirmado e entregue." });
  });

  it("cada bot procura na fila só os comandos que executa (Kex e Nyx dividem o banco)", async () => {
    const { order } = await claimedOrder();
    for (let i = 0; i < 3; i++) await command("security.settings" as never, { automodEnabled: true }, fake.ownerId);
    const mine = await command("order.approve", { orderId: order.id }, fake.staffId);
    expect(await listPendingCommandIds(undefined, undefined, 2, ["order.approve"])).toEqual([mine]);
  });
});
