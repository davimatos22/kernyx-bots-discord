// Teste de ponta a ponta de TODAS as funções: o bot de verdade num Discord simulado.
// Um "robô" usa cada comando (com cada escolha possível) e clica em cada botão, menu e formulário
// que aparece, como o dono da loja e como cliente, em várias rodadas. Nada sai do computador.
//
// Falha se alguma coisa der erro inesperado, ficar sem resposta, mostrar um botão sem função
// ou passar dos limites do Discord. O relatório completo vai para o console.
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

const hoisted = vi.hoisted(() => {
  // Um bot só com a loja e a segurança juntas: todos os comandos existem.
  process.env.MODULES = "loja,seguranca";
  return { errors: [] as string[], warnings: [] as string[] };
});
vi.mock("../../src/discord/cooldown.js", () => ({ hitCooldown: () => 0 }));

import { ChannelType } from "discord.js";
import { env } from "../../src/config/env.js";
import { prisma } from "../../src/database/client.js";
import { commands } from "../../src/discord/commands/index.js";
import { handleInteraction } from "../../src/discord/events/interaction-create.js";
import { registerChannelDeleteEvent } from "../../src/discord/events/channel-delete.js";
import { registerGuildJoin } from "../../src/discord/events/guild-join.js";
import { registerAntiNuke } from "../../src/discord/antinuke.js";
import { registerAutomod } from "../../src/discord/moderation.js";
import { registerProductPostsAutoRefresh } from "../../src/discord/product-posts.js";
import { registerRestockAlerts } from "../../src/discord/shop-reminders.js";
import { registerServerLog } from "../../src/discord/server-log.js";
import { registerStorePanelAutoRefresh } from "../../src/discord/store-panel.js";
import { registerWelcomeEvents } from "../../src/discord/welcome.js";
import { loadCartChannels } from "../../src/discord/cart-channels.js";
import { logger } from "../../src/lib/logger.js";
import { clearSettingsCache } from "../../src/modules/settings/settings.service.js";
import { checkCartChannels } from "../../src/discord/cart-channels.js";
import { runActivationAlerts } from "../../src/discord/activations.js";
import { runAutomaticPaymentJobs, runIntegrationMaintenance } from "../../src/discord/automatic-payments.js";
import { dailyServerBackup } from "../../src/discord/antinuke.js";
import { checkClientBots } from "../../src/discord/bot-monitor.js";
import { endDueGiveaways } from "../../src/discord/giveaways.js";
import { runOrderJobs } from "../../src/discord/jobs/order-jobs.js";
import { warnAboutLicense } from "../../src/discord/license-notices.js";
import { runRoleGrantJobs } from "../../src/discord/role-grants.js";
import { reopenExpiredLock } from "../../src/discord/security.js";
import { remindAbandonedCarts } from "../../src/discord/shop-reminders.js";
import { checkClientStores } from "../../src/discord/store-watch.js";
import { checkInactiveTickets, sweepClosedTicketChannels } from "../../src/discord/tickets.js";
import { syncAllTenantLicenses } from "../../src/modules/licenses/license-sync.service.js";
import { saveConnectedAccount } from "../../src/modules/payments/provider.service.js";
import { endExpiredPromos } from "../../src/modules/products/product.service.js";
import { beat } from "../../src/modules/tenants/heartbeat.js";
import { closeTenantDbs, setClientsDir } from "../../src/modules/tenants/tenant-registry.js";
import { Crawler, fakeAttachment, walk } from "../fixtures/crawler.js";
import { FakeMercadoPago } from "../fixtures/fake-mercadopago.js";
import { FakeDiscord, PNG_1PX } from "../fixtures/fake-discord.js";
import { hasDatabase, isTestSchema, resetDatabase } from "./helpers.js";

type Json = Record<string, unknown>;

/** Internet simulada: fotos e arquivos de teste, Mercado Pago e o canal de backups. */
async function fakeFetch(input: string | URL | Request): Promise<Response> {
  const url = String(input instanceof Request ? input.url : input);
  if (/\.png(\?|$)/.test(url)) return new Response(PNG_1PX, { status: 200, headers: { "content-type": "image/png" } });
  if (/\.txt(\?|$)/.test(url)) return new Response("CHAVE-ARQ-1\nCHAVE-ARQ-2\n", { status: 200, headers: { "content-type": "text/plain" } });
  if (url.includes("/api/webhooks/")) return new Response(JSON.stringify({ id: "1" }), { status: 200 });
  if (url.includes("mercadopago.com")) return new Response(JSON.stringify({ message: "invalid_token" }), { status: 401 });
  if (url.includes("discord.com")) throw new Error(`Teste tentou falar com o Discord de verdade: ${url}`);
  return new Response("não encontrado", { status: 404 });
}

const OPTION = { SUB: 1, GROUP: 2, STRING: 3, INTEGER: 4, BOOLEAN: 5, USER: 6, CHANNEL: 7, ROLE: 8, NUMBER: 10, ATTACHMENT: 11 };

const INTEGERS: Record<string, number> = {
  quantidade: 5,
  posicao: 1,
  horas: 1,
  expiracao: 30,
  aviso: 10,
  alerta_conferencia: 30,
  limite_conferencia: 120,
  lembrete_carrinho: 60,
  usos: 10,
  por_cliente: 1,
  validade_dias: 7,
  ganhadores: 1,
  inatividade_horas: 24,
  dias: 7,
  minutos: 10,
  limite: 3,
  limite_ataque: 3,
  mencoes: 5,
  castigo_minutos: 10,
  avisos_para_castigo: 3,
  apagar_dias: 1,
};

let counter = 0;
function stringValue(command: string, name: string): string {
  counter += 1;
  const map: Record<string, string> = {
    nome: `Teste ${counter}`,
    preco: "10,00",
    valor: "10",
    minimo: "5,00",
    descricao: "Descrição de teste",
    emoji: "🔥",
    duracao: "2m",
    premio: "Prêmio de teste",
    imagem_url: "https://cdn.discordapp.test/produto.png",
    motivo: "Motivo de teste",
    tempo: "10m",
    titulo: "Título de teste",
    mensagem: "Mensagem de teste",
    pergunta: "Quanto é 2 + 2?",
    resposta: "4",
  };
  if (command === "admin" && name === "codigo") return `TESTE${counter}`;
  return map[name] ?? `teste-${counter}`;
}

describe.skipIf(!hasDatabase)("todas as funções do bot, de ponta a ponta (Discord simulado)", () => {
  let fake: FakeDiscord;
  let crawler: Crawler;
  let staffChannel: string;
  let publicChannel: string;
  let clientsDir = "";

  beforeAll(async () => {
    vi.stubGlobal("fetch", fakeFetch);
    vi.spyOn(logger, "error").mockImplementation(((obj: { err?: Error } | string, msg?: string) => {
      const err = typeof obj === "object" ? obj.err : undefined;
      hoisted.errors.push(`${msg ?? obj}${err ? ` → ${err.message} @ ${(err.stack ?? "").split("\n").slice(1, 4).join(" | ")}` : ""}`);
    }) as never);
    vi.spyOn(logger, "warn").mockImplementation(((obj: { err?: Error } | string, msg?: string) => {
      const err = typeof obj === "object" ? obj.err : undefined;
      hoisted.warnings.push(`${msg ?? obj}${err ? ` → ${err.message}` : ""}`);
    }) as never);
    await resetDatabase();
    fake = new FakeDiscord({ guildId: env.DISCORD_GUILD_ID, botId: env.DISCORD_CLIENT_ID });
    const client = fake.createClient();
    registerChannelDeleteEvent(client);
    registerRestockAlerts(client);
    registerStorePanelAutoRefresh(client);
    registerProductPostsAutoRefresh(client);
    registerGuildJoin(client);
    registerWelcomeEvents(client);
    registerAutomod(client);
    registerServerLog(client);
    registerAntiNuke(client);
    await loadCartChannels();
    // Uma loja de cliente cadastrada (para a ficha da loja, a suspensão e as licenças), no mesmo banco de teste.
    clientsDir = mkdtempSync(join(tmpdir(), "kernyx-clientes-"));
    mkdirSync(join(clientsDir, "loja-cliente"), { recursive: true });
    writeFileSync(join(clientsDir, "loja-cliente", ".env"), `DATABASE_URL=${process.env.DATABASE_URL}\nDISCORD_CLIENT_ID=100000000000000009\n`);
    writeFileSync(
      join(clientsDir, "loja-cliente", "cliente.json"),
      JSON.stringify({ id: "loja-cliente", nome: "Loja do Cliente", ativo: true, dono: fake.customerId, modulos: ["loja", "seguranca"], testeAte: new Date(Date.now() + 7 * 86_400_000).toISOString() }),
    );
    setClientsDir(clientsDir);
    crawler = new Crawler(fake, client, handleInteraction as never, {
      maxPerKey: 10,
      maxInteractions: 9000,
      errors: () => hoisted.errors,
      fieldValue: async (field) => {
        if (field === "coupon") return (await prisma.coupon.findFirst({ where: { active: true }, orderBy: { createdAt: "desc" } }))?.code;
        return undefined;
      },
    });
    staffChannel = fake.channelByName("equipe")!.id as string;
    publicChannel = fake.channelByName("geral")!.id as string;
  });

  afterAll(async () => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    fake?.client?.removeAllListeners();
    if (hasDatabase) await resetDatabase();
    clearSettingsCache();
    await closeTenantDbs();
    if (clientsDir) rmSync(clientsDir, { recursive: true, force: true });
    await prisma.$disconnect();
  });

  /** Valores das opções de um comando, inclusive as escolhas do autocomplete. */
  /** Opções que desligam, apagam ou restauram: "sim" só numa variante própria, antes das que ligam. */
  const NEGATIVE = /^(desligar|remover_imagem|encerrar|restaurar|saida_off)$/;

  async function buildOptions(
    command: string,
    path: string[],
    defs: Json[],
    mode: "required" | "all",
    choiceOverride: Record<string, string>,
    actor: string,
    channelId: string,
    bools: "false" | "positive" | "negative" = "false",
  ) {
    const options: Json[] = [];
    const resolved: { users: Json; members: Json; roles: Json; channels: Json; attachments: Json } = { users: {}, members: {}, roles: {}, channels: {}, attachments: {} };
    const nest = (opts: Json[]) => path.reduceRight<Json[]>((inner, name, i) => [{ name, type: i === 0 && path.length === 2 ? OPTION.GROUP : OPTION.SUB, options: inner }], opts);
    for (const def of defs) {
      if (mode === "required" && !def.required) continue;
      const name = def.name as string;
      let value: unknown;
      switch (def.type) {
        case OPTION.STRING:
          if (def.choices) value = choiceOverride[name] ?? (def.choices as Json[])[0]!.value;
          else if (def.autocomplete) {
            const choices = await crawler.autocomplete(actor, channelId, command, nest([...options, { name, type: OPTION.STRING, value: "", focused: true }]));
            if (choices.length === 0) {
              if (!def.required) continue;
              return null; // ainda não há o que escolher (ex.: nenhum produto)
            }
            value = choices[0]!.value;
          } else if (command === "pedido" && name === "codigo") {
            const order = await prisma.order.findFirst({ orderBy: { createdAt: "desc" } });
            value = order?.code ?? "ABC12345";
          } else value = stringValue(command, name);
          break;
        case OPTION.INTEGER:
        case OPTION.NUMBER:
          value = INTEGERS[name] ?? Math.max(1, Number(def.min_value ?? 1));
          break;
        case OPTION.BOOLEAN:
          if (name === "confirmar") value = true;
          else if (bools === "positive") value = !NEGATIVE.test(name);
          else if (bools === "negative") value = NEGATIVE.test(name);
          else value = name === "ativo";
          break;
        case OPTION.USER: {
          // Moderação (expulsar, banir...) vai na segunda conta, para o cliente principal continuar comprando.
          const id = command === "moderar" ? fake.customer2Id : fake.customerId;
          fake.ensureMember(id);
          value = id;
          resolved.users[id] = fake.users.get(id);
          const { user: _user, ...member } = fake.members.get(id)!;
          resolved.members[id] = { ...member, permissions: "0" };
          break;
        }
        case OPTION.CHANNEL: {
          const types = (def.channel_types as number[]) ?? [ChannelType.GuildText];
          let channel = [...fake.channels.values()].find((c) => types.includes(c.type as number) && !c.recipients && (c.type !== ChannelType.GuildText || c.name === "equipe"));
          if (!channel && types.includes(ChannelType.GuildCategory)) {
            channel = fake.addChannel({ name: "Categoria Teste", type: ChannelType.GuildCategory });
            fake.client.actions.ChannelCreate.handle(channel as never);
          }
          if (!channel) return null;
          value = channel.id;
          resolved.channels[channel.id as string] = { id: channel.id, name: channel.name, type: channel.type, permissions: "0" };
          break;
        }
        case OPTION.ROLE: {
          const roleId = name === "admin" ? fake.adminRoleId : name === "suporte" ? fake.staffRoleId : name === "cliente" ? fake.memberRoleId : fake.planRoleId;
          value = roleId;
          resolved.roles[roleId] = fake.roles.get(roleId);
          break;
        }
        case OPTION.ATTACHMENT: {
          const attachment = fakeAttachment("foto.png");
          value = attachment.id;
          resolved.attachments[attachment.id] = attachment;
          break;
        }
        default:
          continue;
      }
      options.push({ name, type: def.type, value });
    }
    return { options: nest(options), resolved };
  }

  interface Run {
    command: string;
    path: string[];
    defs: Json[];
  }

  function allRuns(): Run[] {
    const runs: Run[] = [];
    for (const command of commands) {
      const json = command.data.toJSON() as Json;
      const options = (json.options as Json[]) ?? [];
      const subs = options.filter((o) => o.type === OPTION.SUB || o.type === OPTION.GROUP);
      if (subs.length === 0) runs.push({ command: json.name as string, path: [], defs: options });
      for (const sub of subs) {
        if (sub.type === OPTION.GROUP) {
          for (const inner of (sub.options as Json[]) ?? []) runs.push({ command: json.name as string, path: [sub.name as string, inner.name as string], defs: (inner.options as Json[]) ?? [] });
        } else runs.push({ command: json.name as string, path: [sub.name as string], defs: (sub.options as Json[]) ?? [] });
      }
    }
    return runs;
  }

  const label = (run: Run) => `/${[run.command, ...run.path].join(" ")}`;
  const isRemoval = (run: Run) => /remover|encerrar|sortear-de-novo|desbanir/.test(label(run));
  const isSetup = (run: Run) => /\/(config instalar|seguranca instalar|config licencas|config canais|config cargos)/.test(label(run));
  const isCreation = (run: Run) => / criar$/.test(label(run));

  async function runCommand(run: Run, actor: string, channelId: string) {
    fake.ensureMember(fake.customerId);
    fake.ensureMember(fake.customer2Id);
    type Variant = { mode: "required" | "all"; choices: Record<string, string>; bools?: "false" | "positive" | "negative" };
    const variants: Variant[] = [{ mode: "required", choices: {} }, { mode: "all", choices: {} }];
    // Opções de sim/não: primeiro as que desligam, depois tudo ligado (o estado final fica ligado).
    if (run.defs.some((d) => d.type === OPTION.BOOLEAN && d.name !== "confirmar")) {
      if (run.defs.some((d) => d.type === OPTION.BOOLEAN && NEGATIVE.test(d.name as string))) variants.splice(1, 0, { mode: "all", choices: {}, bools: "negative" });
      variants.push({ mode: "all", choices: {}, bools: "positive" });
    }
    // Cada escolha de cada opção obrigatória (ex.: todos os tipos de entrega e de estoque).
    const withChoices = run.defs.filter((d) => d.choices);
    for (const def of withChoices) {
      for (const choice of (def.choices as Json[]).slice(1)) variants.push({ mode: def.required ? "required" : "all", choices: { [def.name as string]: choice.value as string } });
    }
    if (label(run) === "/admin produto criar") {
      // Todas as combinações de entrega e de estoque.
      const deliveries = (run.defs.find((d) => d.name === "entrega")!.choices as Json[]).map((c) => c.value as string);
      const stocks = (run.defs.find((d) => d.name === "estoque")!.choices as Json[]).map((c) => c.value as string);
      for (const entrega of deliveries) for (const estoque of stocks) variants.push({ mode: "all", choices: { entrega, estoque } });
    }
    for (const variant of variants) {
      const built = await buildOptions(run.command, run.path, run.defs, variant.mode, variant.choices, actor, channelId, variant.bools);
      if (!built) continue;
      await crawler.command(actor, channelId, run.command, built.options, built.resolved);
    }
  }

  /** Uma loja pronta para vender: cada tipo de entrega e de estoque, plano com cargo, variação, promoção, sem estoque e cupom. */
  async function seedShop() {
    const games = await prisma.category.create({ data: { name: `Jogos ${Date.now()}`, emoji: "🎮", active: true } });
    const plans = await prisma.category.create({ data: { name: `Planos ${Date.now()}`, emoji: "⭐", active: true } });
    const base = { active: true, priceCents: 1990, description: "Produto de teste pronto para vender." };
    await prisma.product.create({ data: { ...base, name: "Gift card (texto)", categoryId: games.id, deliveryType: "TEXT", deliveryContent: "Código: GIFT-123", stockMode: "COUNTER", stockCount: 20 } });
    await prisma.product.create({ data: { ...base, name: "Curso (link)", categoryId: games.id, deliveryType: "LINK", deliveryContent: "https://exemplo.test/curso", stockMode: "UNLIMITED" } });
    const key = await prisma.product.create({ data: { ...base, name: "Chave de jogo", categoryId: games.id, deliveryType: "KEY", stockMode: "ITEMS", imageUrl: "https://cdn.discordapp.test/jogo.png" } });
    await prisma.stockItem.createMany({ data: ["K-1", "K-2", "K-3", "K-4", "K-5"].map((content) => ({ productId: key.id, content: `${content}-${Date.now()}` })) });
    const file = await prisma.product.create({ data: { ...base, name: "E-book (arquivo)", categoryId: games.id, deliveryType: "FILE", stockMode: "UNLIMITED" } });
    await prisma.productFile.create({ data: { productId: file.id, name: "ebook.txt", contentType: "text/plain", size: 12, data: Buffer.from("conteudo do ebook") } });
    await prisma.product.create({ data: { ...base, name: "Serviço (manual)", categoryId: games.id, deliveryType: "MANUAL", stockMode: "COUNTER", stockCount: 10 } });
    await prisma.product.create({ data: { ...base, name: "Esgotado", categoryId: games.id, deliveryType: "TEXT", deliveryContent: "x", stockMode: "COUNTER", stockCount: 0 } });
    await prisma.product.create({ data: { ...base, name: "Em promoção", categoryId: games.id, deliveryType: "LINK", deliveryContent: "https://exemplo.test/promo", stockMode: "UNLIMITED", promoPriceCents: 990, promoEndsAt: new Date(Date.now() + 3_600_000) } });
    const plan = await prisma.product.create({ data: { ...base, name: "Plano Kex (30 dias)", priceCents: 2990, categoryId: plans.id, deliveryType: "ROLE", deliveryRoleId: fake.planRoleId, roleDays: 30, stockMode: "UNLIMITED" } });
    await prisma.product.create({ data: { ...base, name: "Plano Kex (90 dias)", priceCents: 7990, categoryId: plans.id, deliveryType: "ROLE", deliveryRoleId: fake.planRoleId, roleDays: 90, stockMode: "UNLIMITED", variantOfId: plan.id } });
    await prisma.coupon.upsert({ where: { code: "TESTE10" }, create: { code: "TESTE10", type: "PERCENT", value: 10, perUserLimit: null }, update: { active: true } });
  }

  function memberWithoutUser(id: string): Json {
    const { user: _user, ...member } = fake.members.get(id)!;
    return member;
  }

  /** Cada pedido aberto pela equipe (reembolsar, reenviar, recuperar...) e por quem comprou. */
  async function ordersPhase() {
    const orders = await prisma.order.findMany({ include: { user: true }, orderBy: { createdAt: "asc" } });
    const byStatus = new Map<string, (typeof orders)[number]>();
    for (const order of orders) byStatus.set(order.status, order);
    // A equipe abre a ficha de quem comprou e cada pedido dele (a tela da equipe, com reembolsar, reenviar...).
    for (const buyer of new Set(orders.map((o) => o.user.discordId))) {
      if (!fake.users.has(buyer)) continue;
      fake.ensureMember(buyer);
      await crawler.command(fake.ownerId, staffChannel, "admin", [
        { name: "cliente", type: OPTION.GROUP, options: [{ name: "ver", type: OPTION.SUB, options: [{ name: "usuario", type: OPTION.USER, value: buyer }] }] },
      ], { users: { [buyer]: fake.users.get(buyer) }, members: { [buyer]: { ...memberWithoutUser(buyer), permissions: "0" } } });
    }
    for (const order of byStatus.values()) {
      await crawler.command(fake.ownerId, staffChannel, "pedido", [{ name: "codigo", type: OPTION.STRING, value: order.code }]);
      if (fake.members.has(order.user.discordId)) {
        await crawler.command(order.user.discordId, publicChannel, "pedido", [{ name: "codigo", type: OPTION.STRING, value: order.code }]);
      }
    }
  }

  /** Ataque simulado (a Nyx contém e oferece restaurar), entrada de pessoas e spam. */
  async function securityPhase(victims?: Json[], attackerId = fake.customer2Id) {
    const client = fake.client;
    const guild = fake.guild;
    const actions = client.actions as unknown as Record<string, { handle(data: unknown, shard?: unknown): unknown }>;
    const shard = { id: 0, status: 0 };
    const before = hoisted.errors.length;
    // Alguém novo entra (boas-vindas e verificação).
    fake.members.delete(fake.customer2Id);
    guild.members.cache.delete(fake.customer2Id);
    fake.ensureMember(fake.customer2Id);
    client.emit("guildMemberAdd", guild.members.cache.get(fake.customer2Id)!);
    // Mensagens repetidas com convite e @everyone (anti-spam).
    for (let i = 0; i < 6; i++) {
      actions.MessageCreate!.handle({
        id: String(1_500_000_000_000_000_000n + BigInt(Date.now() % 1_000_000) * 100n + BigInt(i)),
        channel_id: publicChannel,
        guild_id: guild.id,
        author: fake.users.get(fake.customer2Id),
        member: { roles: [], joined_at: new Date().toISOString(), deaf: false, mute: false, flags: 0 },
        content: i < 5 ? "COMPRE AGORA https://discord.gg/golpe @everyone" : "mensagem normal",
        components: [],
        embeds: [],
        attachments: [],
        timestamp: new Date().toISOString(),
        edited_timestamp: null,
        tts: false,
        mention_everyone: i < 5,
        mentions: [],
        mention_roles: [],
        pinned: false,
        type: 0,
        flags: 0,
      });
    }
    await new Promise((resolve) => setTimeout(resolve, 100));
    // Ataque: uma conta com cargo de admin apaga 3 canais em menos de 1 minuto.
    // (A Nyx lembra de quem já foi contido por 5 minutos: cada ataque de teste usa a conta que for passada.)
    fake.ensureMember(attackerId);
    const attacker = fake.members.get(attackerId)!;
    const rolesBefore = attacker.roles;
    attacker.roles = [fake.adminRoleId];
    actions.GuildMemberUpdate!.handle({ ...attacker, guild_id: guild.id }, shard);
    const targets = victims ?? [0, 1, 2].map((i) => {
      const channel = fake.addChannel({ name: `canal-atacado-${i}`, type: ChannelType.GuildText });
      actions.ChannelCreate!.handle(channel);
      return channel;
    });
    for (const victim of targets) {
      fake.channels.delete(victim.id as string);
      actions.ChannelDelete!.handle(victim);
      actions.GuildAuditLogEntryCreate!.handle({
        guild_id: guild.id,
        id: String(BigInt(victim.id as string) + 1n),
        action_type: 12,
        user_id: attackerId,
        target_id: victim.id,
        changes: [{ key: "name", old_value: victim.name }],
      });
    }
    await new Promise((resolve) => setTimeout(resolve, 300));
    attacker.roles = rolesBefore;
    for (const error of hoisted.errors.slice(before)) crawler.report("segurança (ataque, entrada, spam)", `erro inesperado: ${error}`);
    crawler.collect();
  }

  /** "Máquina do tempo": deixa tudo no banco mais antigo, como se o tempo tivesse passado. */
  async function timeTravel(step: string) {
    const [{ schema }] = await prisma.$queryRaw<{ schema: string }[]>`SELECT current_schema() AS schema`;
    if (!isTestSchema(schema)) throw new Error("A máquina do tempo só roda no schema de teste.");
    const columns = await prisma.$queryRaw<{ table_name: string; column_name: string }[]>`
      SELECT table_name, column_name FROM information_schema.columns
      WHERE table_schema = current_schema() AND data_type LIKE 'timestamp%' AND table_name <> '_prisma_migrations'`;
    const byTable = new Map<string, string[]>();
    for (const c of columns) byTable.set(c.table_name, [...(byTable.get(c.table_name) ?? []), c.column_name]);
    for (const [table, cols] of byTable) {
      await prisma.$executeRawUnsafe(`UPDATE "${table}" SET ${cols.map((c) => `"${c}" = "${c}" - interval '${step}'`).join(", ")}`);
    }
    clearSettingsCache();
    await loadCartChannels();
  }

  /** Todas as rotinas automáticas do bot (as mesmas do dia a dia), uma por uma. */
  async function runJobs(when: string) {
    const client = fake.client;
    const jobs: [string, () => Promise<unknown>][] = [
      ["sinal de vida", () => beat(env.DISCORD_CLIENT_ID, "kex")],
      ["bots dos clientes", () => checkClientBots(client)],
      ["pedidos", () => runOrderJobs(client)],
      ["pagamentos automáticos", () => runAutomaticPaymentJobs(client)],
      ["contas do Mercado Pago", () => runIntegrationMaintenance()],
      ["licenças dos clientes", () => syncAllTenantLicenses()],
      ["ativação dos planos", () => runActivationAlerts(client)],
      ["lojas dos clientes", () => checkClientStores(client)],
      ["aviso de licença", () => warnAboutLicense(client)],
      ["canais de carrinho", () => checkCartChannels(client)],
      ["cargos com prazo", () => runRoleGrantJobs(client)],
      ["carrinhos esquecidos", () => remindAbandonedCarts(client)],
      ["promoções", () => endExpiredPromos()],
      ["sorteios", () => endDueGiveaways(client)],
      ["verificação", () => reopenExpiredLock(client)],
      ["cópia do servidor", () => dailyServerBackup(client)],
      ["tickets parados", () => checkInactiveTickets(client)],
      ["canais de tickets fechados", () => sweepClosedTicketChannels(client)],
    ];
    for (const [name, job] of jobs) {
      const before = hoisted.errors.length;
      try {
        await job();
      } catch (err) {
        crawler.report(`rotina "${name}" (${when})`, `falhou: ${(err as Error).message}`);
      }
      await new Promise((resolve) => setTimeout(resolve, 20));
      for (const error of hoisted.errors.slice(before)) crawler.report(`rotina "${name}" (${when})`, `erro: ${error}`);
    }
    crawler.collect();
  }

  async function round(name: string) {
    // KX_ONLY=moderar (por exemplo) testa só os comandos com esse nome, para investigar um problema.
    const runs = allRuns().filter((r) => !process.env.KX_ONLY || label(r).includes(process.env.KX_ONLY));
    const setup = runs.filter(isSetup);
    const creation = runs.filter((r) => isCreation(r) && !isSetup(r));
    const removal = runs.filter(isRemoval);
    const rest = runs.filter((r) => !setup.includes(r) && !creation.includes(r) && !removal.includes(r));
    const buyers = [fake.customerId, fake.customer2Id];
    const isShopping = (r: Run) => ["loja", "produtos", "comprar", "carrinho", "meus-pedidos", "pedido", "suporte", "ranking", "ajuda", "ping"].includes(r.command);
    for (const run of setup) await runCommand(run, fake.ownerId, staffChannel);
    for (const run of creation) await runCommand(run, fake.ownerId, staffChannel);
    await seedShop();
    // Primeiro o cliente compra (antes de a equipe desativar ou mexer nos produtos).
    for (const run of rest.filter(isShopping)) await runCommand(run, fake.customerId, publicChannel);
    await crawler.crawl({ actors: buyers });
    // O cliente compra cada produto pronto da loja (inclusive os planos), um por um.
    const products = await prisma.product.findMany({ where: { active: true, archivedAt: null } });
    for (const product of products) {
      await crawler.command(fake.customerId, publicChannel, "comprar", [{ name: "produto", type: OPTION.STRING, value: product.id }]);
      await crawler.crawl({ actors: buyers });
    }
    // Depois a equipe: todos os comandos e tudo o que aparecer (inclusive confirmar os pagamentos).
    for (const run of rest) await runCommand(run, fake.ownerId, staffChannel);
    await crawler.crawl();
    for (const run of rest.filter(isShopping)) await runCommand(run, fake.customerId, publicChannel);
    await crawler.crawl();
    await ordersPhase();
    await crawler.crawl();
    await securityPhase();
    await crawler.crawl();
    // Na rodada 2, o que apaga, cancela e recusa vem antes das rotinas (nas outras, no fim).
    if (name.startsWith("rodada 2")) await crawler.crawl({ destructive: true });
    // Compras que ficam esperando: "Já paguei" sem conferência (alerta à equipe) e pedido sem pagar (expira).
    const pending = await prisma.product.findMany({ where: { active: true, archivedAt: null }, take: 3 });
    for (const product of pending) {
      await crawler.command(fake.customerId, publicChannel, "comprar", [{ name: "produto", type: OPTION.STRING, value: product.id }]);
      await crawler.crawl({ actors: buyers });
    }
    for (const step of ["20 minutes", "3 hours", "1 day", "8 days", "40 days"]) {
      await timeTravel(step);
      await runJobs(`${name}, depois de ${step}`);
      await crawler.crawl();
    }
    await ordersPhase();
    await crawler.crawl();
    // Por último, o que apaga, cancela, recusa ou bloqueia.
    await crawler.crawl({ destructive: true });
    for (const run of removal) await runCommand(run, fake.ownerId, staffChannel);
    await crawler.crawl({ destructive: true });
    process.stderr.write(`🔁 ${name}: ${crawler.interactions} interações até agora, ${crawler.problems.length} problema(s).\n`);
  }

  it("usa todos os comandos e clica em tudo, em três rodadas, sem erro", { timeout: 900_000 }, async () => {
    if (process.env.KX_SKIP_ROUNDS) return;
    await round("rodada 1 (servidor novo)");
    if (process.env.KX_ROUNDS === "1") return finish();
    // Rodada 2: com tudo o que já existe (pedidos pagos, entregues, avaliados...), clica de novo em tudo.
    crawler.resetSeen();
    // Rodada 2 com o Mercado Pago (simulado) conectado: pagamento automático, teste, desconectar.
    const mp = new FakeMercadoPago().install();
    const account = mp.addAccount("777");
    await saveConnectedAccount(prisma, {
      account: { id: account.id, nickname: account.nickname, email: account.email, siteId: "MLB" },
      tokens: { accessToken: account.token, refreshToken: `TG-refresh-${account.id}`, expiresAt: new Date(Date.now() + 180 * 86_400_000), accountId: account.id, scope: "offline_access read write", liveMode: true },
      connectedBy: fake.ownerId,
    });
    await round("rodada 2 (loja com movimento e Mercado Pago)");
    // Rodada 3: do zero de novo, para pegar erros que dependem da ordem.
    await resetDatabase();
    clearSettingsCache();
    crawler.resetSeen();
    await round("rodada 3 (do zero)");
    finish();
  });

  function finish() {
    const report = {
      interactions: crawler.interactions,
      coverage: crawler.coverage(),
      problems: crawler.problems,
      unknownRoutes: [...new Set(fake.unknownRoutes)],
      warnings: [...new Set(hoisted.warnings)],
    };
    const file = join(tmpdir(), "kernyx-todas-as-funcoes.json");
    writeFileSync(file, JSON.stringify({ ...report, screens: [...crawler.screens.values()] }, null, 2));
    // Direto no terminal (o vitest esconde o console.log dos testes que passam).
    const lines = [
      `📋 Relatório: ${file}`,
      `✅ ${report.interactions} interações · ${report.coverage.length} comandos/botões diferentes`,
      ...report.problems.slice(0, 60).map((p) => `❌ [${p.actor}] ${p.where}: ${p.problem}`),
      ...(report.unknownRoutes.length ? [`ℹ️ Rotas do Discord não simuladas: ${report.unknownRoutes.join(", ")}`] : []),
    ];
    process.stderr.write(`${lines.join("\n")}\n`);
    expect(report.problems).toEqual([]);
  }

  // -------------------------------------------------------------------
  // Situações que dependem de tempo ou de um estado específico, uma por uma.
  // -------------------------------------------------------------------

  /** Clica no botão mais recente (que a pessoa enxerga) cujo identificador começa com `prefix`. */
  async function clickButton(actor: string, prefix: string) {
    const visible = (m: { visibleTo?: string; dmOf?: string }) => m.visibleTo === actor || m.dmOf === actor || (!m.visibleTo && !m.dmOf);
    const has = (c: Json) => (c.type === 2 || c.type === 3) && !c.disabled && String(c.custom_id ?? "").startsWith(prefix);
    const message = [...fake.messages.values()].reverse().find((m) => visible(m) && [...walk(m.components)].some(has));
    if (!message) throw new Error(`O botão ${prefix} não apareceu para ${crawler.name(actor)}.`);
    const component = [...walk(message.components)].find(has)!;
    if (component.type === 3) {
      await crawler.select(actor, message, component);
      return null;
    }
    return crawler.click(actor, message, component);
  }

  /** Botão de uma mensagem antiga (o bot não mostra mais, mas quem tem a mensagem ainda pode clicar). */
  async function clickOld(actor: string, component: Json) {
    const message = {
      id: String(1_600_000_000_000_000_000n + BigInt(crawler.interactions)),
      channel_id: staffChannel,
      guild_id: fake.guildId,
      author: fake.users.get(fake.botId)!,
      content: "",
      components: [{ type: 1, components: [component] }],
      embeds: [],
      flags: 64,
      attachments: [],
      visibleTo: actor,
      timestamp: new Date().toISOString(),
      edited_timestamp: null,
      tts: false,
      mention_everyone: false,
      mentions: [],
      mention_roles: [],
      pinned: false,
      type: 0,
    };
    fake.messages.set(message.id, message as never);
    if (component.type === 3) return crawler.select(actor, message as never, component);
    return crawler.click(actor, message as never, component);
  }

  async function customerBuys(productId: string) {
    await crawler.command(fake.customerId, publicChannel, "comprar", [{ name: "produto", type: OPTION.STRING, value: productId }]);
    await clickButton(fake.customerId, "cart:buy:");
    await clickButton(fake.customerId, "cart:confirm");
    return prisma.order.findFirstOrThrow({ where: { user: { discordId: fake.customerId } }, orderBy: { createdAt: "desc" } });
  }

  it("situações especiais: ataque, pagamento parado, pedido expirado, Mercado Pago, ticket e botões antigos", { timeout: 300_000 }, async () => {
    await resetDatabase();
    clearSettingsCache();
    crawler.resetSeen();
    fake.ensureMember(fake.customerId);
    fake.ensureMember(fake.customer2Id);
    const own = (name: string, options: Json[] = []) => crawler.command(fake.ownerId, staffChannel, name, options);
    await own("config", [{ name: "instalar", type: OPTION.SUB, options: [] }]);
    await own("seguranca", [{ name: "instalar", type: OPTION.SUB, options: [] }]);
    await seedShop();
    const product = await prisma.product.findFirstOrThrow({ where: { name: "Gift card (texto)" } });
    const covered = new Set<string>();
    const mark = (key: string) => covered.add(key);

    // 1) Ataque ao servidor: a Nyx contém, avisa com "Ver o que sumiu" e restaura.
    await own("seguranca", [{ name: "antinuke", type: OPTION.SUB, options: [{ name: "ligar", type: OPTION.BOOLEAN, value: true }, { name: "limite", type: OPTION.INTEGER, value: 3 }] }]);
    // Canais que existem na cópia de segurança e depois são apagados no ataque.
    const victims = [0, 1, 2].map((i) => {
      const channel = fake.addChannel({ name: `canal-atacado-${i}`, type: ChannelType.GuildText });
      fake.client.actions.ChannelCreate.handle(channel as never);
      return channel;
    });
    await own("seguranca", [{ name: "backup", type: OPTION.SUB, options: [] }]);
    await securityPhase(victims, fake.staffId);
    await clickButton(fake.ownerId, "bkp:preview:");
    mark("bkp:preview");
    await clickButton(fake.ownerId, "bkp:restore:");
    mark("bkp:restore");
    expect(fake.channelByName("canal-atacado-0"), "canal apagado no ataque foi recriado").toBeTruthy();

    // 2) "Já paguei" esperando conferência: depois do prazo, a equipe recebe o alerta com "Abrir pedido".
    await own("config", [{ name: "pedidos", type: OPTION.SUB, options: [{ name: "alerta_conferencia", type: OPTION.INTEGER, value: 30 }] }]);
    const claimed = await customerBuys(product.id);
    await clickButton(fake.customerId, `order:paid:${claimed.id}`);
    await timeTravel("2 hours");
    await runJobs("pagamento parado");
    await clickButton(fake.ownerId, `pay:open:${claimed.id}`);
    mark("pay:open");

    // 3) Pedido que expirou sem pagamento, mas o cliente pagou: a equipe recupera e entrega.
    const expired = await customerBuys(product.id);
    await timeTravel("3 days");
    await runJobs("pedido expirado");
    expect((await prisma.order.findUniqueOrThrow({ where: { id: expired.id } })).status).toBe("EXPIRED");
    await crawler.command(fake.ownerId, staffChannel, "admin", [
      { name: "cliente", type: OPTION.GROUP, options: [{ name: "ver", type: OPTION.SUB, options: [{ name: "usuario", type: OPTION.USER, value: fake.customerId }] }] },
    ], { users: { [fake.customerId]: fake.users.get(fake.customerId) }, members: { [fake.customerId]: { ...memberWithoutUser(fake.customerId), permissions: "0" } } });
    const profile = [...fake.messages.values()].reverse().find((m) => m.visibleTo === fake.ownerId && [...walk(m.components)].some((c) => c.custom_id === "cust:order"))!;
    const select = [...walk(profile.components)].find((c) => c.custom_id === "cust:order")!;
    const option = (select.options as Json[]).find((o) => o.value === expired.id) ?? (select.options as Json[])[0]!;
    await crawler.select(fake.ownerId, profile, { ...select, options: [option] });
    await clickButton(fake.ownerId, `pay:recover:${expired.id}`);
    mark("pay:recover");
    await clickButton(fake.ownerId, `pay:recoveryes:${expired.id}`);
    mark("pay:recoveryes");
    expect(["PAID", "DELIVERED"]).toContain((await prisma.order.findUniqueOrThrow({ where: { id: expired.id } })).status);

    // 4) Mercado Pago (simulado): pagamento automático, "Verificar pagamento" e desconectar.
    const mp = new FakeMercadoPago().install();
    const account = mp.addAccount("888");
    await saveConnectedAccount(prisma, {
      account: { id: account.id, nickname: account.nickname, email: account.email, siteId: "MLB" },
      tokens: { accessToken: account.token, refreshToken: `TG-refresh-${account.id}`, expiresAt: new Date(Date.now() + 180 * 86_400_000), accountId: account.id, scope: "offline_access read write", liveMode: true },
      connectedBy: fake.ownerId,
    });
    await own("config", [{ name: "pagamentos", type: OPTION.SUB, options: [] }]);
    await clickButton(fake.ownerId, "paycfg:mode:mercado_pago");
    const automatic = await customerBuys(product.id);
    await clickButton(fake.customerId, `order:check:${automatic.id}`);
    mark("order:check");
    await own("config", [{ name: "pagamentos", type: OPTION.SUB, options: [] }]);
    await clickButton(fake.ownerId, "paycfg:disconnect");
    await clickButton(fake.ownerId, "paycfg:disconnectyes");
    mark("paycfg:disconnectyes");

    // 5) Ticket: o cliente abre, a equipe fecha (com confirmação).
    await crawler.command(fake.customerId, publicChannel, "suporte");
    await clickButton(fake.customerId, "ticket:open");
    await clickButton(fake.ownerId, "ticket:close:");
    await clickButton(fake.ownerId, "ticket:closeyes:");
    mark("ticket:closeyes");

    // 6) Botões de mensagens antigas que o bot ainda atende.
    const category = await prisma.category.findFirstOrThrow();
    await clickOld(fake.customerId, { type: 3, custom_id: "shop:catsel", options: [{ label: category.name, value: category.id }] });
    mark("shop:catsel");
    await clickOld(fake.ownerId, { type: 2, custom_id: "paycfg:soon", style: 2, label: "Em breve" });
    mark("paycfg:soon");

    for (const key of covered) crawler.visited.set(key, (crawler.visited.get(key) ?? 0) + 1);
    finish();
  });

});
