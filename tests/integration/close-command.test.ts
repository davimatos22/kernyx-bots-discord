// /fechar: fecha o canal de carrinho ou de ticket onde a pessoa está, com as mesmas regras dos botões
// (o cliente do canal ou a equipe; ticket pergunta antes). Útil quando a mensagem com o botão ficou lá
// em cima ou foi apagada.
import { ChannelType, SnowflakeUtil } from "discord.js";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

const hoisted = vi.hoisted(() => {
  process.env.MODULES = "loja";
  return { errors: [] as string[] };
});
vi.mock("../../src/discord/cooldown.js", () => ({ hitCooldown: () => 0 }));

import { env } from "../../src/config/env.js";
import { prisma } from "../../src/database/client.js";
import { loadCartChannels } from "../../src/discord/cart-channels.js";
import { handleInteraction } from "../../src/discord/events/interaction-create.js";
import { logger } from "../../src/lib/logger.js";
import { addToCart } from "../../src/modules/cart/cart.service.js";
import { saveCartChannel } from "../../src/modules/cart-channels/cart-channel.service.js";
import { checkoutCart } from "../../src/modules/orders/order.service.js";
import { claimPayment, confirmPayment } from "../../src/modules/orders/payment.service.js";
import { clearSettingsCache, updateSettings } from "../../src/modules/settings/settings.service.js";
import { Crawler, walk } from "../fixtures/crawler.js";
import { FakeDiscord, type FakeMessage } from "../fixtures/fake-discord.js";
import { createCategory, createProduct, hasDatabase, resetDatabase } from "./helpers.js";

type Json = Record<string, unknown>;

describe.skipIf(!hasDatabase)("/fechar", () => {
  let fake: FakeDiscord;
  let crawler: Crawler;
  let categoryId: string;

  beforeAll(() => {
    vi.spyOn(logger, "error").mockImplementation(((obj: { err?: Error }, msg?: string) => {
      hoisted.errors.push(`${msg} ${obj?.err?.message ?? ""}`);
    }) as never);
    vi.spyOn(logger, "warn").mockImplementation((() => undefined) as never);
  });
  beforeEach(async () => {
    await resetDatabase();
    clearSettingsCache();
    hoisted.errors.length = 0;
    fake = new FakeDiscord({ guildId: env.DISCORD_GUILD_ID, botId: env.DISCORD_CLIENT_ID });
    const client = fake.createClient();
    crawler = new Crawler(fake, client, handleInteraction as never, { errors: () => hoisted.errors });
    const category = fake.addChannel({ name: "Carrinhos", type: ChannelType.GuildCategory });
    fake.client.actions.ChannelCreate.handle(category as never);
    categoryId = category.id as string;
    await updateSettings(
      { cartCategoryId: categoryId, supportRoleId: fake.staffRoleId, logChannelId: fake.channelByName("equipe")!.id as string },
      "teste",
    );
  });
  afterAll(async () => {
    vi.restoreAllMocks();
    await resetDatabase();
    await prisma.$disconnect();
  });

  /** Canal de carrinho do cliente, como o bot cria; `registered` = com o registro no banco. */
  async function cartChannel(registered: boolean): Promise<string> {
    const channel = fake.addChannel({
      id: String(SnowflakeUtil.generate()),
      name: "carrinho-cliente",
      type: ChannelType.GuildText,
      parent_id: categoryId,
      permission_overwrites: [
        { id: fake.customerId, type: 1, allow: "1024", deny: "0" },
        { id: fake.botId, type: 1, allow: "1024", deny: "0" },
      ],
    });
    fake.client.actions.ChannelCreate.handle(channel as never);
    if (registered) await saveCartChannel(fake.customerId, channel.id as string);
    await loadCartChannels();
    return channel.id as string;
  }

  async function ticketChannel(): Promise<{ ticketId: string; channelId: string }> {
    const user = await prisma.user.create({ data: { discordId: fake.customerId, username: "cliente" } });
    const channel = fake.addChannel({ name: "ticket-0001-cliente", type: ChannelType.GuildText });
    fake.client.actions.ChannelCreate.handle(channel as never);
    const ticket = await prisma.ticket.create({ data: { userId: user.id, reason: "Dúvida", channelId: channel.id as string } });
    return { ticketId: ticket.id, channelId: channel.id as string };
  }

  /** Texto de uma mensagem do Discord simulado (conteúdo + textos das telas). */
  const textOf = (m: { components?: Json[]; content?: string }) =>
    (m.content ?? "") + [...walk((m.components ?? []) as Json[])].map((c) => String(c.content ?? "")).join(" ");
  /** O que o bot escreveu no canal (fora das respostas só para quem clicou). */
  const channelText = (channelId: string) =>
    [...fake.messages.values()].filter((m) => m.channel_id === channelId).map(textOf).join(" ");
  /** Mensagens privadas que a pessoa recebeu. */
  const dmText = (discordId: string) =>
    [...fake.messages.values()].filter((m) => (m as { dmOf?: string }).dmOf === discordId).map(textOf).join(" ");

  /** O cliente comprou e recebeu (pedido pago e entregue). */
  async function paidOrder() {
    const category = await createCategory();
    const product = await createProduct({ categoryId: category.id, deliveryType: "TEXT", stockMode: "UNLIMITED", deliveryContent: "acesso" });
    const who = { discordId: fake.customerId, username: "cliente" };
    await addToCart(who, product.id, 1);
    const order = await checkoutCart(who);
    await claimPayment(order.id, who.discordId);
    await confirmPayment(order.id, fake.staffId);
  }

  /** Mensagem do cliente dentro do canal. */
  function customerWrites(channelId: string, content: string) {
    const id = String(SnowflakeUtil.generate());
    fake.messages.set(id, {
      id, channel_id: channelId, guild_id: fake.guildId, author: fake.users.get(fake.customerId)!, content,
      components: [], embeds: [], flags: 0, attachments: [], timestamp: new Date().toISOString(), edited_timestamp: null,
      tts: false, mention_everyone: false, mentions: [], mention_roles: [], pinned: false, type: 0,
    } as never);
  }

  const said = (rec: { messages: { components: Json[]; content: string }[] }) =>
    rec.messages.map((m) => m.content + [...walk(m.components)].map((c) => String(c.content ?? c.label ?? "")).join(" ")).join(" ");

  it("o cliente fecha o próprio canal de carrinho", async () => {
    const channelId = await cartChannel(true);
    const rec = await crawler.command(fake.customerId, channelId, "fechar");
    expect(said(rec)).toMatch(/fechando/i);
    await vi.waitFor(() => expect(fake.channels.has(channelId)).toBe(false), { timeout: 15_000, interval: 250 });
    expect(await prisma.cartChannel.count()).toBe(0);
    expect(hoisted.errors).toEqual([]);
  }, 25_000);

  it("canal de carrinho que ficou sem registro também fecha", async () => {
    const channelId = await cartChannel(false);
    await crawler.command(fake.customerId, channelId, "fechar");
    await vi.waitFor(() => expect(fake.channels.has(channelId)).toBe(false), { timeout: 15_000, interval: 250 });
  }, 25_000);

  it("outra pessoa não fecha o carrinho de alguém; a equipe fecha", async () => {
    const channelId = await cartChannel(true);
    const other = await crawler.command(fake.customer2Id, channelId, "fechar");
    expect(said(other)).toMatch(/são do cliente deste canal/i);
    expect(fake.channels.has(channelId)).toBe(true);
    await crawler.command(fake.staffId, channelId, "fechar");
    await vi.waitFor(() => expect(fake.channels.has(channelId)).toBe(false), { timeout: 15_000, interval: 250 });
  }, 25_000);

  it("no ticket: pergunta antes (como o botão) e fecha ao confirmar", async () => {
    const { ticketId, channelId } = await ticketChannel();
    const rec = await crawler.command(fake.customerId, channelId, "fechar");
    expect(said(rec)).toMatch(/Fechar o ticket/i);
    expect((await prisma.ticket.findUniqueOrThrow({ where: { id: ticketId } })).status).toBe("OPEN");
    const reply = rec.messages.find((m) => [...walk(m.components)].some((c) => c.custom_id === `ticket:closeyes:${ticketId}`));
    expect(reply, "botão Sim, fechar").toBeTruthy();
    const confirm = [...walk(reply!.components)].find((c) => c.custom_id === `ticket:closeyes:${ticketId}`) as Json;
    await crawler.click(fake.customerId, reply as unknown as FakeMessage, confirm);
    expect((await prisma.ticket.findUniqueOrThrow({ where: { id: ticketId } })).status).toBe("CLOSED");
  }, 25_000);

  it("outra pessoa não fecha o ticket de alguém", async () => {
    const { ticketId, channelId } = await ticketChannel();
    const rec = await crawler.command(fake.customer2Id, channelId, "fechar");
    expect(said(rec)).toMatch(/Só o cliente do ticket ou a equipe/i);
    expect((await prisma.ticket.findUniqueOrThrow({ where: { id: ticketId } })).status).toBe("OPEN");
  });

  it("carrinho fechado sem compra: não agradece a compra e diz quem fechou", async () => {
    const channelId = await cartChannel(true);
    await crawler.command(fake.staffId, channelId, "fechar");
    const text = channelText(channelId);
    expect(text).toMatch(/fechado por/i);
    expect(text).not.toMatch(/pela compra/i);
  }, 25_000);

  it("carrinho fechado depois de uma compra paga: agradece a compra", async () => {
    const channelId = await cartChannel(true);
    await paidOrder();
    await crawler.command(fake.customerId, channelId, "fechar");
    expect(channelText(channelId)).toMatch(/Valeu pela compra/i);
  }, 25_000);

  it("ticket fechado pela equipe sem o cliente ter escrito: não agradece o contato", async () => {
    const { ticketId, channelId } = await ticketChannel();
    const rec = await crawler.command(fake.staffId, channelId, "fechar");
    const reply = rec.messages.find((m) => [...walk(m.components)].some((c) => c.custom_id === `ticket:closeyes:${ticketId}`))!;
    await crawler.click(fake.staffId, reply as unknown as FakeMessage, [...walk(reply.components)].find((c) => c.custom_id === `ticket:closeyes:${ticketId}`) as Json);
    const dm = dmText(fake.customerId);
    expect(dm).toMatch(/abrir outro ticket/i);
    expect(dm).not.toMatch(/Valeu pelo contato/i);
  }, 25_000);

  it("ticket em que o cliente conversou: agradece o contato", async () => {
    const { ticketId, channelId } = await ticketChannel();
    customerWrites(channelId, "Oi, preciso de ajuda");
    const rec = await crawler.command(fake.customerId, channelId, "fechar");
    const reply = rec.messages.find((m) => [...walk(m.components)].some((c) => c.custom_id === `ticket:closeyes:${ticketId}`))!;
    await crawler.click(fake.customerId, reply as unknown as FakeMessage, [...walk(reply.components)].find((c) => c.custom_id === `ticket:closeyes:${ticketId}`) as Json);
    expect(dmText(fake.customerId)).toMatch(/Valeu pelo contato/i);
  }, 25_000);

  it("fora de um carrinho ou ticket, explica onde usar", async () => {
    const rec = await crawler.command(fake.customerId, fake.channelByName("geral")!.id as string, "fechar");
    expect(said(rec)).toMatch(/dentro de um canal de carrinho, de pedido ou de ticket/i);
  });
});
