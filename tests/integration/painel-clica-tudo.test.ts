// Painel de ponta a ponta: lê cada formulário de ação do HTML do painel, envia do jeito que o navegador
// enviaria (com os valores que a página já traz e, nos campos vazios, dados de teste), deixa o bot executar
// (Discord simulado, banco de teste, nada de pagamento de verdade) e confere: o painel aceitou, o comando
// terminou sem erro inesperado e a página de volta abre. Como dono (admin), equipe e operador da central.
// No fim, nenhuma página traz segredo, conteúdo de entrega ou a chave PIX inteira.
import { ChannelType, PermissionFlagsBits } from "discord.js";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

vi.hoisted(() => {
  process.env.MODULES = "loja,seguranca";
});

import { env } from "../../src/config/env.js";
import { prisma } from "../../src/database/client.js";
import { runDashboardCommand } from "../../src/discord/dashboard-commands.js";
import type { PrismaClient } from "../../src/generated/prisma/client.js";
import { logger } from "../../src/lib/logger.js";
import { clearSettingsCache, updateSettings } from "../../src/modules/settings/settings.service.js";
import { discordAccessResolver } from "../../src/painel/access.js";
import { discordGuildDirectory } from "../../src/painel/guild-directory.js";
import { FakeDiscord } from "../fixtures/fake-discord.js";
import { createCategory, createProduct, hasDatabase, resetDatabase } from "./helpers.js";
import { csrfFrom, fakeOAuth, loginAs, type Painel, prepareClientStore, startPainel } from "./painel-helpers.js";

const PNG_1PX = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=";
const PIX_KEY = "123e4567-e89b-12d3-a456-426614174000";
const SECRET_CONTENT = "CONTEUDO-SECRETO-DA-ENTREGA";

/** Dados de teste para campos que a página traz vazios (o resto vai como a página mostra). */
const FILL: Record<string, string> = {
  name: "Teste do painel",
  price: "19,90",
  reason: "Motivo do teste do painel",
  content: "CONTEUDO-SECRETO-NOVO",
  keys: "CHAVE-NOVA-1\nCHAVE-NOVA-2",
  code: "PAINEL10",
  value: "10",
  key: PIX_KEY,
  city: "Sao Paulo",
  description: "Descrição de teste",
  note: "Observação de teste",
  count: "5",
  hours: "24",
  days: "30",
  photo: `data:image/png;base64,${PNG_1PX}`,
  file: `data:text/plain;base64,${Buffer.from("arquivo de entrega").toString("base64")}`,
  fileName: "entrega.txt",
};
/** Campos que dependem da ação (ex.: preço da promoção menor que o normal). */
const FILL_BY_TYPE: Record<string, Record<string, string>> = { "product.promo": { price: "1,00" } };
/** O que a pessoa escolheria de diferente do que a página já mostra (ex.: a próxima etapa da ativação). */
const CHOOSE_BY_TYPE: Record<string, Record<string, string>> = { "activation.stage": { stage: "IN_PROGRESS" } };

const decode = (s: string) => s.replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&");

function attrs(tag: string): Record<string, string | true> {
  const out: Record<string, string | true> = {};
  for (const m of tag.replace(/^<\w+/, "").matchAll(/\s([\w:-]+)(?:="([^"]*)")?/g)) out[m[1]!] = m[2] === undefined ? true : decode(m[2]);
  return out;
}

interface ParsedForm {
  action: string;
  type: string;
  fields: [string, string][];
  /** Botão desligado (ex.: receber pelo Mercado Pago sem conta conectada): o navegador não envia. */
  disabled: boolean;
}

/** Formulários de ação da página (os que gravam um comando), com os valores como o navegador enviaria. */
function actionForms(page: string): ParsedForm[] {
  const forms: ParsedForm[] = [];
  for (const m of page.matchAll(/<form\b([^>]*)>([\s\S]*?)<\/form>/g)) {
    const form = attrs(`<form${m[1]}>`);
    const action = String(form.action ?? "");
    if (!/^\/loja\/[^/]+\/acao(\/envio)?$/.test(action)) continue;
    const body = m[2]!;
    const fields: [string, string][] = [];
    for (const input of body.matchAll(/<input\b[^>]*>/g)) {
      const a = attrs(input[0]);
      if (typeof a.name !== "string" || a.type === "file") continue;
      if ((a.type === "checkbox" || a.type === "radio") && !a.checked) continue;
      fields.push([a.name, typeof a.value === "string" ? a.value : a.type === "checkbox" ? "on" : ""]);
    }
    for (const select of body.matchAll(/<select\b([^>]*)>([\s\S]*?)<\/select>/g)) {
      const name = attrs(`<select${select[1]}>`).name;
      if (typeof name !== "string") continue;
      const options = [...select[2]!.matchAll(/<option\b([^>]*)>/g)].map((o) => attrs(`<option${o[1]}>`));
      const chosen = options.find((o) => o.selected) ?? options[0];
      fields.push([name, typeof chosen?.value === "string" ? chosen.value : ""]);
    }
    for (const area of body.matchAll(/<textarea\b([^>]*)>([\s\S]*?)<\/textarea>/g)) {
      const name = attrs(`<textarea${area[1]}>`).name;
      if (typeof name === "string") fields.push([name, decode(area[2]!)]);
    }
    const type = fields.find(([k]) => k === "tipo")?.[1] ?? "";
    const fill = { ...FILL, ...FILL_BY_TYPE[type] };
    const choose = CHOOSE_BY_TYPE[type] ?? {};
    const disabled = /<button\b[^>]*type="submit"[^>]*\sdisabled/.test(body);
    forms.push({ action, type, disabled, fields: fields.map(([k, v]) => [k, choose[k] ?? (v === "" && fill[k] !== undefined ? fill[k]! : v)]) });
  }
  return forms;
}

interface Outcome {
  page: string;
  type: string;
  status: string;
  message: string | null;
}

describe.skipIf(!hasDatabase)("painel: clicar em tudo (formulários → fila → bot)", () => {
  let fake: FakeDiscord;
  let lojab: PrismaClient;
  const painels: Painel[] = [];

  beforeAll(async () => {
    vi.spyOn(logger, "warn").mockImplementation((() => undefined) as never);
    ({ db: lojab } = await prepareClientStore("lojab"));
  }, 120_000);

  beforeEach(async () => {
    await resetDatabase();
    clearSettingsCache();
    fake = new FakeDiscord({ guildId: env.DISCORD_GUILD_ID, botId: env.DISCORD_CLIENT_ID });
    const logs = fake.addChannel({
      name: "logs-loja",
      permission_overwrites: [{ id: env.DISCORD_GUILD_ID, type: 0, allow: "0", deny: String(PermissionFlagsBits.ViewChannel) }],
    }).id as string;
    const store = fake.addChannel({ name: "loja" }).id as string;
    const tickets = fake.addChannel({ name: "Atendimento", type: ChannelType.GuildCategory }).id as string;
    fake.createClient();
    await updateSettings({ supportRoleId: fake.staffRoleId, adminRoleId: fake.adminRoleId, logChannelId: logs, storeChannelId: store, ticketCategoryId: tickets }, "teste");
  });

  afterAll(async () => {
    for (const p of painels) await p.close();
    vi.restoreAllMocks();
    await resetDatabase(lojab);
    await lojab.$disconnect();
    await resetDatabase();
    await prisma.$disconnect();
  });

  /** Painel com o acesso e a lista de canais/cargos lidos do Discord simulado (a mesma lógica de produção). */
  async function as(user: { id: string; username: string }, operators: string[] = []) {
    const discord = (url: string, init?: RequestInit) => fake.request(url, init ?? {});
    const painel = await startPainel({
      oauth: fakeOAuth(user),
      access: discordAccessResolver({ fetch: discord }),
      directory: discordGuildDirectory({ fetch: discord }),
      config: { url: "http://localhost:8090", secure: false, operators },
    });
    painels.push(painel);
    const cookie = await loginAs(painel);
    const csrf = await csrfFrom(painel, cookie);
    const get = (path: string, accept?: string) => fetch(`${painel.base}${path}`, { headers: { cookie, ...(accept ? { accept } : {}) } });
    return { painel, cookie, csrf, get };
  }

  /**
   * Envia todos os formulários de ação das páginas, um por um, e roda cada comando no bot. O painel aceita
   * até 30 ações por minuto por sessão: a cada 25, o teste entra de novo (outra sessão), como outra aba.
   */
  async function clickEverything(login: () => Promise<Awaited<ReturnType<typeof as>>>, pages: string[]) {
    const problems: string[] = [];
    const outcomes: Outcome[] = [];
    let session = await login();
    let sent = 0;
    for (const page of pages) {
      const res = await session.get(page);
      if (res.status !== 200) {
        problems.push(`${page}: a página respondeu ${res.status}`);
        continue;
      }
      for (const form of actionForms(await res.text())) {
        if (form.disabled) continue;
        if (sent > 0 && sent % 25 === 0) session = await login();
        sent += 1;
        const fields = Object.fromEntries(form.fields);
        const body = new URLSearchParams(form.fields);
        body.set("_csrf", session.csrf);
        const post = await fetch(`${session.painel.base}${form.action}`, {
          method: "POST",
          redirect: "manual",
          headers: { "content-type": "application/x-www-form-urlencoded", cookie: session.cookie },
          body: body.toString(),
        });
        if (post.status !== 303) {
          const html = await post.text();
          const title = /<h1>([^<]*)<\/h1>/.exec(html)?.[1];
          // Salvar sem mudar nada: o painel avisa e oferece voltar para a mesma tela (não é erro).
          const backLink = html.includes(`href="${fields.voltar}"`);
          if (!(post.status === 400 && title === "Nada mudou" && backLink)) problems.push(`${page} → ${form.type}: o painel respondeu ${post.status} (${title})`);
          outcomes.push({ page, type: form.type, status: `painel ${post.status}`, message: title ?? null });
          continue;
        }
        const location = post.headers.get("location")!;
        const id = /\/comando\/([a-z0-9]+)/.exec(location)?.[1];
        if (!id) {
          problems.push(`${page} → ${form.type}: voltou para ${location}, não para o acompanhamento`);
          continue;
        }
        await runDashboardCommand(fake.client, id);
        // Todas as ações daqui são da loja oficial (a central também): a fila fica no banco dela.
        const done = await prisma.dashboardCommand.findUniqueOrThrow({ where: { id } });
        outcomes.push({ page, type: form.type, status: done.status, message: done.message });
        if (done.status === "PENDING" || done.status === "RUNNING") problems.push(`${page} → ${form.type}: o bot não executou (${done.status})`);
        if (done.errorCode) problems.push(`${page} → ${form.type}: erro inesperado no bot (${done.message})`);
        if (done.status !== "DONE") continue;
        // Volta para o lugar certo: a página do produto criado, ou a página de onde a ação saiu.
        const json = (await (await session.get(location, "application/json")).json()) as { next: string | null };
        const back = json.next ?? decodeURIComponent(/[?&]voltar=([^&]+)/.exec(location)?.[1] ?? "");
        if (!back) problems.push(`${page} → ${form.type}: sem página de volta`);
        else if (back !== fields.voltar && !json.next) problems.push(`${page} → ${form.type}: volta para ${back}, não para ${fields.voltar}`);
        else {
          const backStatus = (await session.get(back)).status;
          const gone = form.type === "product.archive" || form.type === "category.delete" || form.type === "coupon.delete";
          if (backStatus !== 200 && !(gone && backStatus === 404)) problems.push(`${page} → ${form.type}: a página de volta (${back}) respondeu ${backStatus}`);
        }
      }
    }
    return { problems, outcomes };
  }

  /** Nenhuma página traz segredo, conteúdo de entrega, chave inteira do estoque ou a chave PIX inteira. */
  async function assertNoSecrets(session: Awaited<ReturnType<typeof as>>, pages: string[]) {
    const secrets = [SECRET_CONTENT, "CONTEUDO-SECRETO-NOVO", "CHAVE-SECRETA-0001", "CHAVE-NOVA-1", PIX_KEY, env.DISCORD_TOKEN, env.SECRET_KEY, process.env.MP_CLIENT_SECRET ?? "segredo"].filter(
      (s): s is string => Boolean(s && s.length >= 8),
    );
    for (const page of pages) {
      const html = await (await session.get(page)).text();
      for (const secret of secrets) expect(html.includes(secret), `${page} mostra um segredo`).toBe(false);
    }
  }

  async function seedStore() {
    const vip = await createCategory("VIP");
    const games = await createCategory("Jogos");
    const text = await createProduct({ categoryId: vip.id, deliveryType: "TEXT", stockMode: "UNLIMITED", deliveryContent: SECRET_CONTENT, priceCents: 2990 });
    const keys = await createProduct({ categoryId: games.id, deliveryType: "KEY", stockMode: "ITEMS", keys: ["CHAVE-SECRETA-0001", "CHAVE-SECRETA-0002"] });
    const file = await createProduct({ categoryId: games.id, deliveryType: "FILE", stockMode: "UNLIMITED" });
    const role = await createProduct({ categoryId: vip.id, deliveryType: "ROLE", stockMode: "UNLIMITED" });
    const manual = await createProduct({ categoryId: games.id, deliveryType: "MANUAL", stockMode: "COUNTER", stockCount: 4 });
    await prisma.coupon.create({ data: { code: "BEMVINDO", type: "PERCENT", value: 10 } });
    const buyer = await prisma.user.create({ data: { discordId: fake.customerId, username: "cliente" } });
    const order = (status: "WAITING_PAYMENT" | "PAID" | "DELIVERED", code: string, productId = text.id) =>
      prisma.order.create({
        data: {
          code,
          userId: buyer.id,
          customerName: "cliente",
          status,
          paymentMethod: "PIX",
          subtotalCents: 2990,
          totalCents: 2990,
          expiresAt: new Date(Date.now() + 3_600_000),
          paidAt: status === "WAITING_PAYMENT" ? null : new Date(),
          paymentClaimedAt: status === "WAITING_PAYMENT" ? new Date() : null,
          items: { create: [{ productId, productName: "Produto", unitPriceCents: 2990, quantity: 1, totalCents: 2990, deliveryType: "TEXT" }] },
        },
      });
    const waiting = await order("WAITING_PAYMENT", "PED-A1");
    const paid = await order("PAID", "PED-A2", manual.id);
    const delivered = await order("DELIVERED", "PED-A3");
    await prisma.review.create({ data: { orderId: delivered.id, userId: buyer.id, rating: 5, comment: "Muito bom" } });
    const channel = fake.addChannel({ name: "ticket-0001" }).id as string;
    const ticket = await prisma.ticket.create({ data: { number: 1, userId: buyer.id, reason: "payment", channelId: channel, status: "OPEN", orderId: waiting.id } });
    return { products: [text, keys, file, role, manual], orders: [waiting, paid, delivered], ticket, buyer };
  }

  it("como dono (admin): todas as telas de edição e de pedidos", async () => {
    const data = await seedStore();
    const login = () => as({ id: fake.ownerId, username: "dono" });
    const base = "/loja/kernyx";
    const pages = [
      ...data.orders.map((o) => `${base}/pedido/${o.id}`),
      `${base}/produtos`,
      // O estoque antes da página do produto (que termina com "Remover produto").
      ...data.products.flatMap((p) => [`${base}/estoque/${p.id}`, `${base}/produto/${p.id}`]),
      `${base}/categorias`,
      `${base}/cupons`,
      `${base}/cliente/${fake.customerId}`,
      `${base}/avaliacoes`,
      `${base}/ticket/${data.ticket.id}`,
      `${base}/configuracoes`,
      `${base}/seguranca`,
    ];
    const { problems, outcomes } = await clickEverything(login, pages);
    const refused = outcomes.filter((o) => o.status !== "DONE");
    console.info(`dono: ${outcomes.length} ações; recusadas pelo bot: ${refused.map((r) => `${r.type} (${r.message})`).join(" | ") || "nenhuma"}`);
    expect(problems).toEqual([]);
    // Recusas do bot são regras de negócio com texto para a pessoa (nunca erro técnico).
    for (const r of refused) expect(r.message, `${r.page} → ${r.type}`).toBeTruthy();
    expect(outcomes.filter((o) => o.status === "DONE").length).toBeGreaterThan(30);
    await assertNoSecrets(await login(), [...pages, base, `${base}/pedidos`, `${base}/registro`, `${base}/clientes`]);
  }, 240_000);

  it("como equipe: pedidos, cliente, avaliações e ticket (o que é de admin nem aparece)", async () => {
    const data = await seedStore();
    const login = () => as({ id: fake.staffId, username: "suporte" });
    const base = "/loja/kernyx";
    const pages = [...data.orders.map((o) => `${base}/pedido/${o.id}`), `${base}/ticket/${data.ticket.id}`, `${base}/cliente/${fake.customerId}`, `${base}/avaliacoes`];
    const { problems, outcomes } = await clickEverything(login, pages);
    console.info(`equipe: ${outcomes.map((o) => `${o.type}=${o.status}${o.status === "DONE" ? "" : ` (${o.message})`}`).join(", ")}`);
    expect(problems).toEqual([]);
    expect(outcomes.length).toBeGreaterThan(3);
    for (const o of outcomes) expect(o.message, `${o.page} → ${o.type}`).toBeTruthy();
    const staff = await login();
    for (const page of [`${base}/configuracoes`, `${base}/cupons`, `${base}/seguranca`]) expect((await staff.get(page)).status).toBe(403);
  }, 240_000);

  it("como operador da central: suspender e reativar uma loja, etapa e observação da ativação", async () => {
    const plan = await createProduct({ categoryId: (await createCategory("Planos")).id, deliveryType: "ROLE", stockMode: "UNLIMITED" });
    const buyer = await prisma.user.create({ data: { discordId: fake.customerId, username: "cliente" } });
    const order = await prisma.order.create({
      data: {
        code: "PED-PLANO",
        userId: buyer.id,
        customerName: "cliente",
        status: "DELIVERED",
        subtotalCents: 2990,
        totalCents: 2990,
        expiresAt: new Date(),
        paidAt: new Date(),
        items: { create: [{ productId: plan.id, productName: "Plano Kex", unitPriceCents: 2990, quantity: 1, totalCents: 2990, deliveryType: "ROLE" }] },
      },
    });
    await prisma.planActivation.create({ data: { orderId: order.id, startsAt: new Date(), dueAt: new Date(Date.now() + 72 * 3_600_000) } });
    const login = () => as({ id: fake.ownerId, username: "operador" }, [fake.ownerId]);
    const first = await clickEverything(login, ["/central/loja/lojab", "/central/ativacoes"]);
    expect(first.problems).toEqual([]);
    expect(first.outcomes.map((o) => `${o.type}=${o.status}`)).toEqual(expect.arrayContaining(["tenant.suspend=DONE", "activation.stage=DONE", "activation.note=DONE"]));
    // Suspensa: a ficha agora oferece reativar.
    const second = await clickEverything(login, ["/central/loja/lojab"]);
    expect(second.problems).toEqual([]);
    expect(second.outcomes.map((o) => `${o.type}=${o.status}`)).toEqual(["tenant.reinstate=DONE"]);
  }, 240_000);
});
