// Quem saiu ou foi banido do servidor não compra mais por botões antigos no privado (aviso de
// reposição, carrinho esquecido): o pedido novo exige estar no servidor da loja.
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
import { clearSettingsCache } from "../../src/modules/settings/settings.service.js";
import { Crawler, walk } from "../fixtures/crawler.js";
import { FakeDiscord, type FakeMessage } from "../fixtures/fake-discord.js";
import { createCategory, createProduct, hasDatabase, resetDatabase } from "./helpers.js";

type Json = Record<string, unknown>;

describe.skipIf(!hasDatabase)("compra pelo privado", () => {
  let fake: FakeDiscord;
  let crawler: Crawler;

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
    crawler = new Crawler(fake, fake.createClient(), handleInteraction as never, { errors: () => hoisted.errors });
    const category = await createCategory();
    const product = await createProduct({ categoryId: category.id, deliveryType: "TEXT", deliveryContent: "x", stockMode: "COUNTER", stockCount: 5 });
    await addToCart({ discordId: fake.customerId, username: "cliente" }, product.id, 1);
  });
  afterAll(async () => {
    vi.restoreAllMocks();
    await resetDatabase();
    await prisma.$disconnect();
  });

  /** "Confirmar e pagar" numa mensagem antiga no privado do cliente. */
  async function confirmFromDm() {
    const message = {
      id: String(1_800_000_000_000_000_000n + BigInt(crawler.interactions)),
      channel_id: fake.dmChannelOf(fake.customerId),
      author: fake.users.get(fake.botId)!,
      content: "",
      components: [{ type: 1, components: [{ type: 2, style: 3, custom_id: "cart:confirm", label: "Confirmar e pagar com PIX" }] }],
      embeds: [],
      flags: 32768,
      attachments: [],
      dmOf: fake.customerId,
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
    const rec = await crawler.click(fake.customerId, message, [...walk(message.components)][1] as Json);
    return rec.messages.map((m) => [...walk(m.components)].map((c) => String(c.content ?? "")).join(" ")).join(" ");
  }

  it("quem saiu do servidor não cria pedido pelo privado", async () => {
    fake.members.delete(fake.customerId);
    fake.guild.members.cache.delete(fake.customerId);
    expect(await confirmFromDm()).toMatch(/precisa estar no servidor/i);
    expect(await prisma.order.count()).toBe(0);
  });

  it("quem está no servidor compra normalmente pelo privado", async () => {
    await confirmFromDm();
    expect(await prisma.order.count()).toBe(1);
  });
});
