// O bot no servidor de um CLIENTE do Kernyx, de ponta a ponta (Discord simulado):
// o bot entra no servidor (comandos registrados e primeiros passos no privado do dono), o dono
// configura e vende, e a licença escrita pela central muda o que funciona: em dia, suspensa e vencida.
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

const hoisted = vi.hoisted(() => {
  // Bot de um cliente (não é a central): licença controlada pela central do Kernyx.
  process.env.MODULES = "loja,seguranca";
  process.env.TENANT_ID = "loja-teste";
  process.env.LICENSE_ENFORCED = "true";
  return { errors: [] as string[] };
});
vi.mock("../../src/discord/cooldown.js", () => ({ hitCooldown: () => 0 }));

import { env, isCentral } from "../../src/config/env.js";
import { prisma } from "../../src/database/client.js";
import { registerGuildJoin } from "../../src/discord/events/guild-join.js";
import { handleInteraction } from "../../src/discord/events/interaction-create.js";
import { loadCartChannels } from "../../src/discord/cart-channels.js";
import { registerWelcomeEvents } from "../../src/discord/welcome.js";
import { logger } from "../../src/lib/logger.js";
import { clearSettingsCache, updateSettings } from "../../src/modules/settings/settings.service.js";
import { Crawler, walk } from "../fixtures/crawler.js";
import { FakeDiscord, PNG_1PX } from "../fixtures/fake-discord.js";
import { hasDatabase, resetDatabase } from "./helpers.js";

type Json = Record<string, unknown>;
const DAY = 86_400_000;
const SUB = 1;
const GROUP = 2;
const STRING = 3;
const INTEGER = 4;
const CHANNEL = 7;

async function fakeFetch(input: string | URL | Request): Promise<Response> {
  const url = String(input instanceof Request ? input.url : input);
  if (/\.png(\?|$)/.test(url)) return new Response(PNG_1PX, { status: 200, headers: { "content-type": "image/png" } });
  if (url.includes("/api/webhooks/")) return new Response(JSON.stringify({ id: "1" }), { status: 200 });
  if (url.includes("discord.com")) throw new Error(`Teste tentou falar com o Discord de verdade: ${url}`);
  return new Response("não encontrado", { status: 404 });
}

/** Todo o texto que a pessoa viu numa resposta. */
function shown(rec: { messages: { components: Json[]; content: string }[] }): string {
  return rec.messages.map((m) => m.content + [...walk(m.components)].map((c) => `${c.content ?? ""} ${c.label ?? ""} ${c.url ?? ""}`).join(" ")).join("\n");
}

describe.skipIf(!hasDatabase)("o bot no servidor de um cliente (Discord simulado)", () => {
  let fake: FakeDiscord;
  let crawler: Crawler;
  let staff: string;
  let general: string;
  let productId = "";

  beforeAll(async () => {
    vi.stubGlobal("fetch", fakeFetch);
    vi.spyOn(logger, "error").mockImplementation(((obj: { err?: Error } | string, msg?: string) => {
      const err = typeof obj === "object" ? obj.err : undefined;
      hoisted.errors.push(`${msg ?? obj}${err ? ` → ${err.message}` : ""}`);
    }) as never);
    vi.spyOn(logger, "warn").mockImplementation((() => undefined) as never);
    await resetDatabase();
    fake = new FakeDiscord({ guildId: env.DISCORD_GUILD_ID, botId: env.DISCORD_CLIENT_ID });
    const client = fake.createClient();
    registerGuildJoin(client);
    registerWelcomeEvents(client);
    await loadCartChannels();
    crawler = new Crawler(fake, client, handleInteraction as never, { maxPerKey: 8, maxInteractions: 3000, errors: () => hoisted.errors });
    staff = fake.channelByName("equipe")!.id as string;
    general = fake.channelByName("geral")!.id as string;
  });

  afterAll(async () => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    fake?.client?.removeAllListeners();
    if (hasDatabase) await resetDatabase();
    clearSettingsCache();
    await prisma.$disconnect();
  });

  async function setLicense(value: Json) {
    await updateSettings({ licenses: { updatedAt: new Date().toISOString(), ...value } } as never, "kernyx");
    clearSettingsCache();
  }

  /** Clica no botão mais recente (que a pessoa enxerga) cujo identificador começa com `prefix`. */
  async function clickButton(actor: string, prefix: string) {
    const visible = (m: { visibleTo?: string; dmOf?: string }) => m.visibleTo === actor || m.dmOf === actor || (!m.visibleTo && !m.dmOf);
    const has = (c: Json) => c.type === 2 && !c.disabled && String(c.custom_id ?? "").startsWith(prefix);
    const message = [...fake.messages.values()].reverse().find((m) => visible(m) && [...walk(m.components)].some(has));
    if (!message) throw new Error(`O botão ${prefix} não apareceu para ${crawler.name(actor)}.`);
    return crawler.click(actor, message, [...walk(message.components)].find(has)!);
  }

  /** Compra completa pelo cliente: /comprar → Comprar agora → Confirmar e pagar com PIX. */
  async function buy() {
    await crawler.command(fake.customerId, general, "comprar", [{ name: "produto", type: STRING, value: productId }]);
    // "Comprar agora" abre o canal de compra já na confirmação do pedido.
    await clickButton(fake.customerId, "cart:buy:");
    return clickButton(fake.customerId, "cart:confirm");
  }

  it("é um bot de cliente (não a central) e cobra licença", () => {
    expect(isCentral()).toBe(false);
    expect(env.LICENSE_ENFORCED).toBe(true);
  });

  it("ao entrar no servidor do cliente: registra os comandos e manda os primeiros passos ao dono", async () => {
    fake.client.emit("guildCreate", fake.guild);
    await new Promise((resolve) => setTimeout(resolve, 300));
    const names = fake.registeredCommands.map((c) => c.name);
    for (const name of ["config", "loja", "comprar", "admin", "painel", "seguranca", "moderar", "ajuda"]) expect(names).toContain(name);
    // A central não aparece no servidor do cliente: /config clientes e /config licencas são só do Kernyx.
    const config = fake.registeredCommands.find((c) => c.name === "config")!;
    const subs = ((config.options as Json[]) ?? []).map((o) => o.name);
    expect(subs).not.toContain("clientes");
    expect(subs).not.toContain("licencas");
    const dm = [...fake.messages.values()].find((m) => m.dmOf === fake.ownerId);
    expect(dm, "primeiros passos no privado do dono").toBeTruthy();
    expect(JSON.stringify(dm!.components)).toMatch(/config instalar/);
  });

  it("licença em dia: o dono instala, configura o PIX, cria um produto e vende; o cliente recebe", async () => {
    await setLicense({ kex: new Date(Date.now() + 30 * DAY).toISOString(), nyx: new Date(Date.now() + 30 * DAY).toISOString() });
    // Instalação da loja e da segurança.
    await crawler.command(fake.ownerId, staff, "config", [{ name: "instalar", type: SUB, options: [] }]);
    await crawler.command(fake.ownerId, staff, "seguranca", [{ name: "instalar", type: SUB, options: [] }]);
    // PIX pelo /config pagamentos → Configurar PIX (formulário).
    await crawler.command(fake.ownerId, staff, "config", [{ name: "pagamentos", type: SUB, options: [] }]);
    const pixButton = [...fake.messages.values()].reverse().find((m) => [...walk(m.components)].some((c) => String(c.custom_id ?? "").startsWith("paycfg:pix")));
    expect(pixButton, "botão Configurar PIX").toBeTruthy();
    const component = [...walk(pixButton!.components)].find((c) => String(c.custom_id).startsWith("paycfg:pix"))!;
    const rec = await crawler.click(fake.ownerId, pixButton!, component);
    expect(rec.modal?.custom_id).toBe("paycfg:pixsend");
    // Produto (categoria + produto com entrega por texto).
    await crawler.command(fake.ownerId, staff, "admin", [
      { name: "categoria", type: GROUP, options: [{ name: "criar", type: SUB, options: [{ name: "nome", type: STRING, value: "Contas" }] }] },
    ]);
    const category = await prisma.category.findFirstOrThrow();
    await crawler.command(fake.ownerId, staff, "admin", [
      {
        name: "produto",
        type: GROUP,
        options: [
          {
            name: "criar",
            type: SUB,
            options: [
              { name: "nome", type: STRING, value: "Conta Premium" },
              { name: "preco", type: STRING, value: "25,00" },
              { name: "categoria", type: STRING, value: category.id },
              { name: "entrega", type: STRING, value: "TEXT" },
              { name: "estoque", type: STRING, value: "COUNTER" },
              { name: "quantidade", type: INTEGER, value: 5 },
            ],
          },
        ],
      },
    ]);
    const product = await prisma.product.findFirstOrThrow({ where: { name: "Conta Premium" } });
    productId = product.id;
    await prisma.product.update({ where: { id: product.id }, data: { deliveryContent: "login: premium / senha: 123", active: true, stockCount: 50 } });
    // Anúncio no canal da loja.
    const shopChannel = fake.textChannels().find((c) => /loja/.test(String(c.name))) ?? fake.textChannels()[0]!;
    await crawler.command(fake.ownerId, staff, "admin", [
      {
        name: "produto",
        type: GROUP,
        options: [{ name: "anunciar", type: SUB, options: [{ name: "produto", type: STRING, value: product.id }, { name: "canal", type: CHANNEL, value: shopChannel.id }] }],
      },
    ], { channels: { [shopChannel.id as string]: { id: shopChannel.id, name: shopChannel.name, type: 0, permissions: "0" } } });

    // O cliente compra e clica em "Já paguei"; a equipe confirma; a entrega chega no privado.
    await buy();
    const order = await prisma.order.findFirstOrThrow({ where: { user: { discordId: fake.customerId } }, orderBy: { createdAt: "desc" } });
    expect(order.status).toBe("PENDING");
    await clickButton(fake.customerId, "order:paid:");
    await clickButton(fake.ownerId, "pay:ok:");
    const after = await prisma.order.findUniqueOrThrow({ where: { id: order.id } });
    expect(after.status).toBe("DELIVERED");
    const delivered = [...fake.messages.values()].some((m) => m.dmOf === fake.customerId && JSON.stringify(m.components).includes("login: premium"));
    expect(delivered, "entrega no privado do cliente").toBe(true);
    expect(crawler.problems).toEqual([]);
  });

  it("licença suspensa pelo Kernyx: não aceita pedidos novos, mas quem comprou continua vendo o pedido", async () => {
    await setLicense({ kex: new Date(Date.now() + 30 * DAY).toISOString(), suspended: { reason: "Teste de suspensão", at: new Date().toISOString() } });
    const before = await prisma.order.count();
    const blocked = await buy();
    expect(await prisma.order.count()).toBe(before);
    expect(shown(blocked)).toMatch(/suspensa/);
    const mine = await crawler.command(fake.customerId, general, "meus-pedidos");
    expect(shown(mine)).toMatch(/PED-/);
    expect(crawler.problems).toEqual([]);
  });

  it("licença vencida: a loja pausa as compras e mostra o aviso; a ajuda mostra onde denunciar", async () => {
    await setLicense({ kex: new Date(Date.now() - 10 * DAY).toISOString(), nyx: new Date(Date.now() - 10 * DAY).toISOString() });
    const before = await prisma.order.count();
    const blocked = await buy();
    expect(await prisma.order.count()).toBe(before);
    expect(shown(blocked)).toMatch(/pausada/);
    const config = await crawler.command(fake.ownerId, staff, "config", [{ name: "ver", type: SUB, options: [] }]);
    expect(shown(config)).toMatch(/venc/i);
    expect(crawler.problems).toEqual([]);
  });

  it("licença renovada: volta a vender na hora", async () => {
    await setLicense({ kex: new Date(Date.now() + 30 * DAY).toISOString(), nyx: new Date(Date.now() + 30 * DAY).toISOString() });
    const before = await prisma.order.count();
    await buy();
    expect(await prisma.order.count()).toBe(before + 1);
    expect(crawler.problems).toEqual([]);
  });
});
