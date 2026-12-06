// Painel, Fase 5: central do operador. Só quem está em PAINEL_OPERADORES vê (para os outros, 404, mesmo
// sendo admin da central); a ficha mostra sinais (nunca prova); suspender, reativar e mexer nas ativações
// viram comandos para o bot da central, com motivo e loja válidos.
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { prisma } from "../../src/database/client.js";
import type { PrismaClient } from "../../src/generated/prisma/client.js";
import { hasDatabase, resetDatabase } from "./helpers.js";
import { csrfFrom, fakeAccess, fakeOAuth, loginAs, PAINEL_URL, type Painel, postForm, prepareClientStore, startPainel } from "./painel-helpers.js";

const OP = { id: "300000000000000201", username: "Operador" };
const ANA = { id: "300000000000000101", username: "Ana" };

describe.skipIf(!hasDatabase)("painel: central do operador", () => {
  let lojab: PrismaClient;
  const painels: Painel[] = [];

  async function as(user: typeof OP) {
    const painel = await startPainel({
      oauth: fakeOAuth(user),
      access: fakeAccess({ [`${OP.id}:kernyx`]: "admin", [`${ANA.id}:kernyx`]: "admin" }),
      config: { url: PAINEL_URL, secure: false, operators: [OP.id] },
      central: true,
    });
    painels.push(painel);
    const cookie = await loginAs(painel);
    const csrf = await csrfFrom(painel, cookie);
    const act = (fields: Record<string, string>) => postForm(painel, "/loja/kernyx/acao", cookie, { _csrf: csrf, chave: `c-${Math.random().toString(36).slice(2)}`, ...fields });
    const get = (path: string) => fetch(`${painel.base}${path}`, { headers: { cookie } });
    return { act, get };
  }

  beforeAll(async () => {
    ({ db: lojab } = await prepareClientStore("lojab", { dono: "300000000000000301" }));
  }, 120_000);
  beforeEach(async () => {
    await resetDatabase();
    await resetDatabase(lojab);
  });
  afterAll(async () => {
    for (const p of painels) await p.close();
    await resetDatabase(lojab);
    await lojab.$disconnect();
    await resetDatabase();
    await prisma.$disconnect();
  });

  it("quem não opera o Kernyx não vê a central (404), mesmo sendo admin da loja oficial", async () => {
    const ana = await as(ANA);
    for (const path of ["/central", "/central/loja/lojab", "/central/ativacoes", "/central/saude"]) expect((await ana.get(path)).status).toBe(404);
    expect((await ana.act({ tipo: "tenant.suspend", tenantId: "lojab", reason: "Venda de contas roubadas" })).status).toBe(404);
    expect(await prisma.dashboardCommand.count()).toBe(0);
  });

  it("o operador vê as lojas e a ficha com os sinais (sem prova, só para conferir)", async () => {
    const category = await lojab.category.create({ data: { name: "Jogos" } });
    await lojab.product.create({ data: { name: "Cheat aimbot premium", priceCents: 1000, categoryId: category.id, deliveryType: "MANUAL", stockMode: "UNLIMITED", active: true } });
    const op = await as(OP);
    const list = await (await op.get("/central")).text();
    expect(list).toContain("Loja B");
    expect(list).toContain("1 sinal<");
    const report = await (await op.get("/central/loja/lojab")).text();
    // Texto do painel (o do Discord continua o mesmo): plural certo e as palavras suspeitas entre parênteses.
    expect(report).toMatch(/1 produto à venda com palavras de itens proibidos \(&quot;cheat&quot;, &quot;aimbot&quot;\)/);
    expect(report).toContain("Suspender a loja");
    expect((await op.get("/central/loja/kernyx")).status).toBe(404);
    expect((await op.get("/central/loja/naoexiste")).status).toBe(404);
  });

  it("suspender e reativar viram comandos do bot da central, com motivo e loja válidos", async () => {
    const op = await as(OP);
    const short = await op.act({ tipo: "tenant.suspend", tenantId: "lojab", reason: "abc" });
    expect(short.status).toBe(400);
    expect(await short.text()).toMatch(/motivo com 5 a 300/);
    expect((await op.act({ tipo: "tenant.suspend", tenantId: "kernyx", reason: "Não pode suspender a central" })).status).toBe(404);
    expect((await op.act({ tipo: "tenant.suspend", tenantId: "naoexiste", reason: "Loja que não existe aqui" })).status).toBe(404);
    expect((await op.act({ tipo: "tenant.suspend", tenantId: "lojab", reason: "Venda de contas roubadas" })).status).toBe(303);
    const command = await prisma.dashboardCommand.findFirstOrThrow();
    expect(command).toMatchObject({ type: "tenant.suspend", requestedBy: OP.id, payload: { tenantId: "lojab", reason: "Venda de contas roubadas" } });
    // O comando fica no banco da central, nunca no da loja suspensa.
    expect(await lojab.dashboardCommand.count()).toBe(0);
  });

  it("ativações: lista as abertas e muda a etapa pela fila", async () => {
    const user = await prisma.user.create({ data: { discordId: "200000000000000501", username: "cliente-plano" } });
    const paidAt = new Date(Date.now() - 80 * 3_600_000);
    const order = await prisma.order.create({
      data: { code: "PED-PLANO1", userId: user.id, customerName: user.username, status: "DELIVERED", subtotalCents: 2990, totalCents: 2990, expiresAt: paidAt, paidAt },
    });
    await prisma.planActivation.create({ data: { orderId: order.id, startsAt: paidAt, dueAt: new Date(paidAt.getTime() + 72 * 3_600_000) } });
    const op = await as(OP);
    const page = await (await op.get("/central/ativacoes")).text();
    expect(page).toContain("PED-PLANO1");
    expect(page).toContain("Atrasad");
    expect((await op.act({ tipo: "activation.stage", orderId: order.id, stage: "INVENTADO" })).status).toBe(400);
    expect((await op.act({ tipo: "activation.stage", orderId: order.id, stage: "IN_PROGRESS" })).status).toBe(303);
    expect((await prisma.dashboardCommand.findFirstOrThrow()).payload).toEqual({ orderId: order.id, stage: "IN_PROGRESS" });
    expect((await (await op.get("/central/saude")).text())).toContain("Loja B");
  });
});
