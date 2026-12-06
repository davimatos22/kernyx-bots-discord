// Registro dos canais de carrinho com o banco de verdade (schema de teste).
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { prisma } from "../../src/database/client.js";
import { addToCart } from "../../src/modules/cart/cart.service.js";
import {
  cancelCartChannelClose,
  findCartChannelByUser,
  forgetCartChannel,
  findAnyCartChannelByUser,
  hasOpenOrders,
  markCartChannelClosing,
  saveCartChannel,
  scheduleCartChannelClose,
} from "../../src/modules/cart-channels/cart-channel.service.js";
import {
  attachTicketChannel,
  closeTicketByChannel,
  closeTicketRecord,
  createTicketRecord,
  listClosedTicketChannels,
} from "../../src/modules/tickets/ticket.service.js";
import { checkoutCart } from "../../src/modules/orders/order.service.js";
import { claimPayment, confirmPayment } from "../../src/modules/orders/payment.service.js";
import { createCategory, createProduct, customer, hasDatabase, resetDatabase } from "./helpers.js";

describe.skipIf(!hasDatabase)("canais de carrinho e de tickets (banco)", () => {
  beforeEach(async () => {
    await resetDatabase();
  });
  afterAll(async () => {
    if (hasDatabase) await resetDatabase();
    await prisma.$disconnect();
  });

  it("guarda um canal por cliente e troca pelo novo quando o antigo some", async () => {
    const who = customer();
    await saveCartChannel(who.discordId, "100000000000000001");
    await scheduleCartChannelClose(who.discordId, new Date(Date.now() + 60_000));
    const replaced = await saveCartChannel(who.discordId, "100000000000000002");
    expect(replaced.channelId).toBe("100000000000000002");
    expect(replaced.closeAt).toBeNull();
    expect(await prisma.cartChannel.count()).toBe(1);
  });

  it("marca e cancela o fechamento; esquecer remove só uma vez", async () => {
    const who = customer();
    await saveCartChannel(who.discordId, "100000000000000003");
    const at = new Date(Date.now() + 3_600_000);
    expect((await scheduleCartChannelClose(who.discordId, at))?.closeAt?.getTime()).toBe(at.getTime());
    await cancelCartChannelClose("100000000000000003");
    expect((await findCartChannelByUser(who.discordId))?.closeAt).toBeNull();
    expect(await forgetCartChannel("100000000000000003")).not.toBeNull();
    expect(await forgetCartChannel("100000000000000003")).toBeNull();
    expect(await scheduleCartChannelClose(who.discordId, at)).toBeNull();
  });

  it("canal sendo fechado não é mais usado, mas continua registrado até ser apagado", async () => {
    const who = customer();
    await saveCartChannel(who.discordId, "100000000000000004");
    expect(await markCartChannelClosing("100000000000000004")).toBe(true);
    expect(await markCartChannelClosing("100000000000000004")).toBe(false);
    expect(await findCartChannelByUser(who.discordId)).toBeNull();
    expect((await findAnyCartChannelByUser(who.discordId))?.closedAt).not.toBeNull();
    const reopened = await saveCartChannel(who.discordId, "100000000000000005");
    expect(reopened.closedAt).toBeNull();
  });

  it("ticket fechado com canal sobrando aparece na varredura até o canal ser apagado", async () => {
    const who = customer();
    const ticket = await createTicketRecord(who, { reason: "other", description: null, orderId: null });
    await attachTicketChannel(ticket.id, "100000000000000006");
    expect(await listClosedTicketChannels(new Date())).toEqual([]);
    await closeTicketRecord(ticket.id, who.discordId);
    expect((await listClosedTicketChannels(new Date())).map((t) => t.channelId)).toEqual(["100000000000000006"]);
    // O canal foi apagado: o ticket já estava fechado (não volta nada), e sai da varredura.
    expect(await closeTicketByChannel("100000000000000006")).toBeNull();
    expect(await listClosedTicketChannels(new Date())).toEqual([]);
  });

  it("pedido em andamento segura o canal; entregue libera", async () => {
    const categoryId = (await createCategory()).id;
    const product = await createProduct({ categoryId, deliveryType: "TEXT", stockMode: "UNLIMITED", deliveryContent: "acesso" });
    const who = customer();
    expect(await hasOpenOrders(who.discordId)).toBe(false);
    await addToCart(who, product.id, 1);
    const order = await checkoutCart(who);
    expect(await hasOpenOrders(who.discordId)).toBe(true);
    await claimPayment(order.id, who.discordId);
    expect(await hasOpenOrders(who.discordId)).toBe(true);
    const { order: paid } = await confirmPayment(order.id, "300000000000000000");
    expect(paid.status).toBe("DELIVERED");
    expect(await hasOpenOrders(who.discordId)).toBe(false);
  });
});
