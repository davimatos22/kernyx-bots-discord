// Quem é da equipe não decide sobre um pedido próprio: um atendente que compra na loja não pode
// aprovar o próprio "Já paguei", recuperar, marcar como entregue ou reembolsar o próprio pedido
// (receberia sem pagar). Só um administrador (o dono da loja) pode. Reembolso e recuperação de
// pedido do Mercado Pago mexem com dinheiro de verdade: só administradores.
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

const hoisted = vi.hoisted(() => {
  process.env.MODULES = "loja";
  return { errors: [] as string[] };
});
vi.mock("../../src/discord/cooldown.js", () => ({ hitCooldown: () => 0 }));

import { env } from "../../src/config/env.js";
import { prisma } from "../../src/database/client.js";
import { handleInteraction } from "../../src/discord/events/interaction-create.js";
import { logger } from "../../src/lib/logger.js";
import { addToCart } from "../../src/modules/cart/cart.service.js";
import { checkoutCart } from "../../src/modules/orders/order.service.js";
import { claimPayment } from "../../src/modules/orders/payment.service.js";
import { clearSettingsCache, updateSettings } from "../../src/modules/settings/settings.service.js";
import { Crawler, walk } from "../fixtures/crawler.js";
import { FakeDiscord, type FakeMessage } from "../fixtures/fake-discord.js";
import { createCategory, createProduct, hasDatabase, resetDatabase } from "./helpers.js";

type Json = Record<string, unknown>;

describe.skipIf(!hasDatabase)("equipe e o próprio pedido", () => {
  let fake: FakeDiscord;
  let crawler: Crawler;
  let staffChannel: string;

  beforeAll(() => {
    vi.spyOn(logger, "error").mockImplementation(((obj: { err?: Error }, msg?: string) => {
      hoisted.errors.push(`${msg} ${obj?.err?.message ?? ""}`);
    }) as never);
    vi.spyOn(logger, "warn").mockImplementation((() => undefined) as never);
  });
  beforeEach(async () => {
    await resetDatabase();
    clearSettingsCache();
    fake = new FakeDiscord({ guildId: env.DISCORD_GUILD_ID, botId: env.DISCORD_CLIENT_ID });
    const client = fake.createClient();
    crawler = new Crawler(fake, client, handleInteraction as never, { errors: () => hoisted.errors });
    staffChannel = fake.channelByName("equipe")!.id as string;
    await updateSettings({ supportRoleId: fake.staffRoleId, logChannelId: staffChannel }, "teste");
  });
  afterAll(async () => {
    vi.restoreAllMocks();
    await resetDatabase();
    await prisma.$disconnect();
  });

  /** Pedido feito por `buyerId`, com "Já paguei" clicado. */
  async function claimedOrderOf(buyerId: string) {
    const category = await createCategory();
    const product = await createProduct({ categoryId: category.id, deliveryType: "TEXT", deliveryContent: "CHAVE-SECRETA", stockMode: "COUNTER", stockCount: 5 });
    const buyer = { discordId: buyerId, username: fake.users.get(buyerId)!.username };
    await addToCart(buyer, product.id, 1);
    const order = await checkoutCart(buyer);
    await claimPayment(order.id, buyerId);
    return order;
  }

  /** Clica num botão da equipe (como o da mensagem de conferência no canal de logs). */
  async function staffClick(actor: string, customId: string) {
    const message = {
      id: String(1_700_000_000_000_000_000n + BigInt(crawler.interactions)),
      channel_id: staffChannel,
      guild_id: fake.guildId,
      author: fake.users.get(fake.botId)!,
      content: "",
      components: [{ type: 1, components: [{ type: 2, style: 3, custom_id: customId, label: "Ação" }] }],
      embeds: [],
      flags: 32768,
      attachments: [],
      timestamp: new Date().toISOString(),
      edited_timestamp: null,
      tts: false,
      mention_everyone: false,
      mentions: [],
      mention_roles: [],
      pinned: false,
      type: 0,
    } as unknown as FakeMessage;
    fake.messages.set(message.id, message);
    const component = [...walk(message.components)].find((c) => c.custom_id === customId) as Json;
    return crawler.click(actor, message, component);
  }

  const said = (rec: { messages: { components: Json[]; content: string }[] }) =>
    rec.messages.map((m) => m.content + [...walk(m.components)].map((c) => String(c.content ?? "")).join(" ")).join(" ");

  it("atendente não aprova o próprio pagamento", async () => {
    const order = await claimedOrderOf(fake.staffId);
    const rec = await staffClick(fake.staffId, `pay:ok:${order.id}`);
    expect(said(rec)).toMatch(/pedido é seu/i);
    expect((await prisma.order.findUniqueOrThrow({ where: { id: order.id } })).status).toBe("WAITING_PAYMENT");
  });

  it("atendente não recusa, não recupera e não reembolsa o próprio pedido", async () => {
    const order = await claimedOrderOf(fake.staffId);
    for (const id of [`pay:noyes:${order.id}`, `pay:recoveryes:${order.id}`]) {
      const rec = await staffClick(fake.staffId, id);
      expect(said(rec), id).toMatch(/pedido é seu/i);
    }
    await prisma.order.update({ where: { id: order.id }, data: { status: "DELIVERED", paidAt: new Date() } });
    const refund = await staffClick(fake.staffId, `pay:refund:${order.id}`);
    expect(refund.modal, "o formulário de reembolso não abre").toBeUndefined();
    expect(said(refund)).toMatch(/pedido é seu/i);
    expect((await prisma.order.findUniqueOrThrow({ where: { id: order.id } })).status).toBe("DELIVERED");
  });

  it("outro atendente (ou o dono) aprova normalmente", async () => {
    const order = await claimedOrderOf(fake.customerId);
    await staffClick(fake.staffId, `pay:ok:${order.id}`);
    expect(["PAID", "DELIVERED"]).toContain((await prisma.order.findUniqueOrThrow({ where: { id: order.id } })).status);
  });

  it("o dono da loja (administrador) pode decidir um pedido dele", async () => {
    const order = await claimedOrderOf(fake.ownerId);
    await staffClick(fake.ownerId, `pay:ok:${order.id}`);
    expect(["PAID", "DELIVERED"]).toContain((await prisma.order.findUniqueOrThrow({ where: { id: order.id } })).status);
  });

  it("reembolso de pedido do Mercado Pago (dinheiro de verdade): só administrador", async () => {
    const order = await claimedOrderOf(fake.customerId);
    await prisma.order.update({ where: { id: order.id }, data: { status: "DELIVERED", paidAt: new Date(), paymentMethod: "MERCADO_PAGO" } });
    const rec = await staffClick(fake.staffId, `pay:refund:${order.id}`);
    expect(rec.modal).toBeUndefined();
    expect(said(rec)).toMatch(/administradores/i);
  });
});
