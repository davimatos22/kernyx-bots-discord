// Canal do pedido: o canal de carrinho é só para montar o carrinho. No "Confirmar e pagar", o bot abre
// um canal só daquele pedido (na categoria "Pedidos") com o PIX, o "Já paguei" e, depois, a entrega.
// Assim a equipe vê separado quem só está olhando e quem está pagando.
import { ChannelType, SnowflakeUtil } from "discord.js";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

const hoisted = vi.hoisted(() => {
  process.env.MODULES = "loja";
  return { errors: [] as string[] };
});
vi.mock("../../src/discord/cooldown.js", () => ({ hitCooldown: () => 0 }));

import { env } from "../../src/config/env.js";
import { prisma } from "../../src/database/client.js";
import { loadCartChannels, notifyCustomer, scheduleCloseAfterDelivery } from "../../src/discord/cart-channels.js";
import { handleInteraction } from "../../src/discord/events/interaction-create.js";
import { checkOrderChannels } from "../../src/discord/order-channels.js";
import { messageView } from "../../src/discord/ui/common.js";
import { logger } from "../../src/lib/logger.js";
import { addToCart } from "../../src/modules/cart/cart.service.js";
import { saveCartChannel } from "../../src/modules/cart-channels/cart-channel.service.js";
import { closeOrder } from "../../src/modules/orders/order.service.js";
import { clearSettingsCache, updateSettings } from "../../src/modules/settings/settings.service.js";
import { Crawler, walk } from "../fixtures/crawler.js";
import { FakeDiscord, type FakeMessage } from "../fixtures/fake-discord.js";
import { createCategory, createProduct, hasDatabase, resetDatabase } from "./helpers.js";

type Json = Record<string, unknown>;

describe.skipIf(!hasDatabase)("canal do pedido", () => {
  let fake: FakeDiscord;
  let crawler: Crawler;
  let cartCategoryId: string;
  let orderCategoryId: string;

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
    const category = (name: string) => {
      const c = fake.addChannel({ name, type: ChannelType.GuildCategory });
      fake.client.actions.ChannelCreate.handle(c as never);
      return c.id as string;
    };
    cartCategoryId = category("Carrinhos");
    orderCategoryId = category("Pedidos");
    await updateSettings(
      {
        cartCategoryId,
        orderCategoryId,
        supportRoleId: fake.staffRoleId,
        logChannelId: fake.channelByName("equipe")!.id as string,
      },
      "teste",
    );
  });
  afterAll(async () => {
    vi.restoreAllMocks();
    await resetDatabase();
    await prisma.$disconnect();
  });

  const textOf = (m: { components?: Json[]; content?: string }) =>
    (m.content ?? "") + [...walk((m.components ?? []) as Json[])].map((c) => String(c.content ?? c.label ?? "")).join(" ");
  const channelText = (channelId: string) =>
    [...fake.messages.values()].filter((m) => m.channel_id === channelId).map(textOf).join(" ");
  const said = (rec: { messages: { components: Json[]; content: string }[] }) => rec.messages.map(textOf).join(" ");

  /** Cliente com um produto no carrinho e o canal de carrinho aberto. */
  async function cartReady(): Promise<string> {
    const cat = await createCategory();
    const product = await createProduct({ categoryId: cat.id, deliveryType: "TEXT", deliveryContent: "x", stockMode: "UNLIMITED", priceCents: 1000 });
    await addToCart({ discordId: fake.customerId, username: "cliente" }, product.id, 1);
    const channel = fake.addChannel({
      id: String(SnowflakeUtil.generate()),
      name: "carrinho-cliente",
      type: ChannelType.GuildText,
      parent_id: cartCategoryId,
      permission_overwrites: [
        { id: fake.customerId, type: 1, allow: "1024", deny: "0" },
        { id: fake.botId, type: 1, allow: "1024", deny: "0" },
      ],
    });
    fake.client.actions.ChannelCreate.handle(channel as never);
    await saveCartChannel(fake.customerId, channel.id as string);
    await loadCartChannels();
    return channel.id as string;
  }

  /** Clica em "Confirmar e pagar" dentro do canal de carrinho. */
  async function confirmInCart(cartChannelId: string) {
    const message = {
      id: String(SnowflakeUtil.generate()),
      channel_id: cartChannelId,
      guild_id: fake.guildId,
      author: fake.users.get(fake.botId)!,
      content: "",
      components: [{ type: 1, components: [{ type: 2, style: 3, custom_id: "cart:confirm", label: "Confirmar e pagar" }] }],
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
    return crawler.click(fake.customerId, message, (message.components[0] as Json & { components: Json[] }).components[0]!);
  }

  const orderChannels = () => [...fake.channels.values()].filter((c) => c.parent_id === orderCategoryId);

  it("Confirmar e pagar abre o canal do pedido em Pedidos, com o PIX; o carrinho mostra o atalho e fecha logo", async () => {
    const cartChannelId = await cartReady();
    const rec = await confirmInCart(cartChannelId);
    const order = await prisma.order.findFirstOrThrow();

    const [channel] = orderChannels();
    expect(channel, "canal do pedido criado na categoria Pedidos").toBeTruthy();
    expect(String(channel!.name)).toMatch(/^pedido-/);
    const channelId = channel!.id as string;
    expect((await prisma.orderChannel.findUniqueOrThrow({ where: { orderId: order.id } })).channelId).toBe(channelId);
    // O PIX e o "Já paguei" ficam no canal do pedido.
    expect(channelText(channelId)).toContain(order.code);
    expect([...fake.messages.values()].some((m) => m.channel_id === channelId && [...walk(m.components as Json[])].some((c) => c.custom_id === `order:paid:${order.id}`))).toBe(true);
    // No carrinho, só o atalho para o canal do pedido.
    expect(said(rec)).toContain(`<#${channelId}>`);
    // O canal de carrinho fecha sozinho logo (o pedido não o segura mais).
    expect((await prisma.cartChannel.findFirstOrThrow()).closeAt).not.toBeNull();
    expect(hoisted.errors).toEqual([]);
  }, 25_000);

  it("sem a categoria Pedidos configurada, o canal do pedido fica na categoria dos carrinhos", async () => {
    await updateSettings({ orderCategoryId: null }, "teste");
    const cartChannelId = await cartReady();
    await confirmInCart(cartChannelId);
    const channel = [...fake.channels.values()].find((c) => String(c.name).startsWith("pedido-"));
    expect(channel?.parent_id).toBe(cartCategoryId);
  }, 25_000);

  it("se o Discord não deixar criar o canal do pedido, o PIX aparece no próprio carrinho (como antes)", async () => {
    const cartChannelId = await cartReady();
    fake.failures.push({ method: "POST", path: /\/guilds\/\d+\/channels$/, status: 500 });
    const rec = await confirmInCart(cartChannelId);
    const order = await prisma.order.findFirstOrThrow();
    expect(said(rec)).toContain(order.code);
    expect(orderChannels()).toHaveLength(0);
  }, 25_000);

  it("os avisos do pedido e o fechamento depois da entrega vão para o canal do pedido", async () => {
    const cartChannelId = await cartReady();
    await confirmInCart(cartChannelId);
    const order = await prisma.order.findFirstOrThrow();
    const channelId = orderChannels()[0]!.id as string;

    await notifyCustomer(fake.client, fake.customerId, messageView("info", "AVISO-DO-PEDIDO"), order.id);
    expect(channelText(channelId)).toContain("AVISO-DO-PEDIDO");
    expect(channelText(cartChannelId)).not.toContain("AVISO-DO-PEDIDO");

    await prisma.order.update({ where: { id: order.id }, data: { status: "DELIVERED", paidAt: new Date() } });
    await scheduleCloseAfterDelivery(fake.client, fake.customerId, order.id);
    expect((await prisma.orderChannel.findUniqueOrThrow({ where: { orderId: order.id } })).closeAt).not.toBeNull();
    expect(channelText(channelId)).toMatch(/fecha sozinho/i);
  }, 25_000);

  it("pedido cancelado: a conferência periódica marca e depois fecha o canal (histórico na equipe)", async () => {
    const cartChannelId = await cartReady();
    await confirmInCart(cartChannelId);
    const order = await prisma.order.findFirstOrThrow();
    const channelId = orderChannels()[0]!.id as string;
    await closeOrder(order.id, "CANCELLED", { reason: "teste", actorId: fake.customerId });

    await checkOrderChannels(fake.client);
    const row = await prisma.orderChannel.findUniqueOrThrow({ where: { orderId: order.id } });
    expect(row.closeAt).not.toBeNull();
    await prisma.orderChannel.update({ where: { id: row.id }, data: { closeAt: new Date(Date.now() - 1000) } });
    await checkOrderChannels(fake.client);
    await vi.waitFor(() => expect(fake.channels.has(channelId)).toBe(false), { timeout: 15_000, interval: 250 });
    expect(await prisma.orderChannel.count()).toBe(0);
  }, 30_000);

  it("/fechar dentro do canal do pedido fecha o canal (o pedido continua em Meus pedidos)", async () => {
    const cartChannelId = await cartReady();
    await confirmInCart(cartChannelId);
    const order = await prisma.order.findFirstOrThrow();
    const channelId = orderChannels()[0]!.id as string;
    const other = await crawler.command(fake.customer2Id, channelId, "fechar");
    expect(said(other)).toMatch(/do cliente deste pedido/i);
    await crawler.command(fake.customerId, channelId, "fechar");
    await vi.waitFor(() => expect(fake.channels.has(channelId)).toBe(false), { timeout: 15_000, interval: 250 });
    expect((await prisma.order.findUniqueOrThrow({ where: { id: order.id } })).status).toBe("PENDING");
  }, 30_000);
});
