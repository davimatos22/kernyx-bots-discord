// Canal de carrinho que sobrou sem registro no banco (ex.: uma falha antiga fez o bot esquecer o canal):
// o botão "Fechar agora" respondia "Esse canal já está fechando." para sempre e a conferência periódica
// nunca via o canal (ela só olha o banco). Aconteceu de verdade no servidor do Kernyx.
import { ChannelType, SnowflakeUtil } from "discord.js";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

const hoisted = vi.hoisted(() => {
  process.env.MODULES = "loja";
  return { errors: [] as string[] };
});
vi.mock("../../src/discord/cooldown.js", () => ({ hitCooldown: () => 0 }));

import { env } from "../../src/config/env.js";
import { prisma } from "../../src/database/client.js";
import { checkCartChannels, loadCartChannels } from "../../src/discord/cart-channels.js";
import { handleInteraction } from "../../src/discord/events/interaction-create.js";
import { logger } from "../../src/lib/logger.js";
import { AuditType } from "../../src/modules/audit/audit.types.js";
import { clearSettingsCache, updateSettings } from "../../src/modules/settings/settings.service.js";
import { Crawler, walk } from "../fixtures/crawler.js";
import { FakeDiscord, type FakeMessage } from "../fixtures/fake-discord.js";
import { hasDatabase, resetDatabase } from "./helpers.js";

type Json = Record<string, unknown>;

describe.skipIf(!hasDatabase)("canal de carrinho sem registro no banco", () => {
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
    await loadCartChannels();
  });
  afterAll(async () => {
    vi.restoreAllMocks();
    await resetDatabase();
    await prisma.$disconnect();
  });

  /** Canal de carrinho do cliente, como o bot cria, mas sem o registro no banco. */
  function orphanChannel(options: { createdHoursAgo?: number } = {}): string {
    const createdAt = Date.now() - (options.createdHoursAgo ?? 0) * 3_600_000;
    const channel = fake.addChannel({
      id: String(SnowflakeUtil.generate({ timestamp: createdAt })),
      name: "carrinho-cliente",
      type: ChannelType.GuildText,
      parent_id: categoryId,
      permission_overwrites: [
        { id: fake.customerId, type: 1, allow: "1024", deny: "0" },
        { id: fake.botId, type: 1, allow: "1024", deny: "0" },
      ],
    });
    fake.client.actions.ChannelCreate.handle(channel as never);
    return channel.id as string;
  }

  /** Clica em "Fechar agora" dentro do canal. */
  async function clickClose(actor: string, channelId: string) {
    const message = {
      id: String(SnowflakeUtil.generate()),
      channel_id: channelId,
      guild_id: fake.guildId,
      author: fake.users.get(fake.botId)!,
      content: "",
      components: [{ type: 1, components: [{ type: 2, style: 2, custom_id: "cartch:close", label: "Fechar agora" }] }],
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
    const component = [...walk(message.components)].find((c) => c.custom_id === "cartch:close") as Json;
    return crawler.click(actor, message, component);
  }

  const said = (rec: { messages: { components: Json[]; content: string }[] }) =>
    rec.messages.map((m) => m.content + [...walk(m.components)].map((c) => String(c.content ?? "")).join(" ")).join(" ");

  it("o cliente do canal clica em Fechar agora: o canal fecha (histórico na equipe) e é apagado", async () => {
    const channelId = orphanChannel();
    const rec = await clickClose(fake.customerId, channelId);
    expect(said(rec)).not.toMatch(/já está fechando/i);
    await vi.waitFor(() => expect(fake.channels.has(channelId)).toBe(false), { timeout: 15_000, interval: 250 });
    expect(await prisma.auditLog.findFirst({ where: { type: AuditType.CartChannelClosed, targetId: channelId } })).not.toBeNull();
    expect(hoisted.errors).toEqual([]);
  }, 25_000);

  it("a equipe também fecha; outra pessoa não", async () => {
    const channelId = orphanChannel();
    const other = await clickClose(fake.customer2Id, channelId);
    expect(said(other)).toMatch(/são do cliente deste canal/i);
    expect(fake.channels.has(channelId)).toBe(true);
    await clickClose(fake.staffId, channelId);
    await vi.waitFor(() => expect(fake.channels.has(channelId)).toBe(false), { timeout: 15_000, interval: 250 });
  }, 25_000);

  it("conferência periódica: canal sem registro e sem uso há horas é fechado; o recém-criado fica", async () => {
    const old = orphanChannel({ createdHoursAgo: 5 });
    const fresh = orphanChannel();
    await checkCartChannels(fake.client);
    await vi.waitFor(() => expect(fake.channels.has(old)).toBe(false), { timeout: 15_000, interval: 250 });
    expect(fake.channels.has(fresh)).toBe(true);
  }, 25_000);
});
