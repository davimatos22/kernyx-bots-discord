// Fila do painel, lado do painel: quem pode pedir o quê, chave única (clique duplo = um comando só),
// ninguém decide o próprio pedido, item de outra loja não existe aqui, e o acompanhamento do comando.
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { prisma } from "../../src/database/client.js";
import type { PrismaClient } from "../../src/generated/prisma/client.js";
import { hasDatabase, resetDatabase } from "./helpers.js";
import { csrfFrom, fakeAccess, fakeOAuth, loginAs, type Painel, postForm, prepareClientStore, startPainel } from "./painel-helpers.js";

const ANA = { id: "300000000000000101", username: "Ana" };
const BIA = { id: "300000000000000102", username: "Bia" };
const CAIO = { id: "300000000000000104", username: "Caio" };

type Db = PrismaClient | typeof prisma;

async function makeOrder(db: Db, buyerId: string, status: "WAITING_PAYMENT" | "PAID" | "DELIVERED" = "WAITING_PAYMENT", paymentMethod = "PIX") {
  const user = await db.user.upsert({ where: { discordId: buyerId }, create: { discordId: buyerId, username: `cliente-${buyerId.slice(-3)}` }, update: {} });
  return db.order.create({
    data: {
      code: `PED-${Math.random().toString(36).slice(2, 10).toUpperCase()}`,
      userId: user.id,
      customerName: user.username,
      status,
      paymentMethod,
      subtotalCents: 1000,
      totalCents: 1000,
      expiresAt: new Date(Date.now() + 3_600_000),
      paidAt: status === "WAITING_PAYMENT" ? null : new Date(),
    },
  });
}

describe.skipIf(!hasDatabase)("painel: ações pela fila", () => {
  let lojab: PrismaClient;
  const painels: Painel[] = [];

  async function as(user: typeof ANA) {
    const painel = await startPainel({
      oauth: fakeOAuth(user),
      access: fakeAccess({ [`${ANA.id}:kernyx`]: "admin", [`${BIA.id}:kernyx`]: "staff", [`${CAIO.id}:kernyx`]: "admin" }),
    });
    painels.push(painel);
    const cookie = await loginAs(painel);
    const csrf = await csrfFrom(painel, cookie);
    const act = (fields: Record<string, string>) => postForm(painel, "/loja/kernyx/acao", cookie, { _csrf: csrf, chave: `chave-${Math.random().toString(36).slice(2)}`, ...fields });
    const get = (path: string, accept?: string) => fetch(`${painel.base}${path}`, { headers: { cookie, ...(accept ? { accept } : {}) } });
    return { painel, cookie, csrf, act, get };
  }

  beforeAll(async () => {
    ({ db: lojab } = await prepareClientStore("lojab"));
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

  it("a equipe confirma um pagamento: vira comando na fila e a página acompanha", async () => {
    const order = await makeOrder(prisma, "200000000000000011");
    const bia = await as(BIA);
    expect(await (await bia.get(`/loja/kernyx/pedido/${order.id}`)).text()).toContain("Confirmar pagamento");
    const res = await bia.act({ tipo: "order.approve", orderId: order.id, voltar: `/loja/kernyx/pedido/${order.id}` });
    expect(res.status).toBe(303);
    const location = res.headers.get("location")!;
    expect(location).toMatch(/^\/loja\/kernyx\/comando\/[a-z0-9]+\?voltar=/);
    const command = await prisma.dashboardCommand.findFirstOrThrow();
    expect(command).toMatchObject({ type: "order.approve", status: "PENDING", requestedBy: BIA.id, payload: { orderId: order.id } });

    const json = await (await bia.get(location, "application/json")).json();
    expect(json).toMatchObject({ status: "PENDING" });
    expect(await (await bia.get(location)).text()).toContain("Enviado ao bot da loja");
  });

  it("link pessoal do Mercado Pago só para quem pediu (nem outro admin vê); link fora do lugar esperado não aparece", async () => {
    const done = (type: string, requestedBy: string, href: string) =>
      prisma.dashboardCommand.create({
        data: { type, payload: {}, requestedBy, requestKey: `k-${Math.random()}`, status: "DONE", message: "Pronto.", result: { link: { href, label: "Abrir" } }, expiresAt: new Date(Date.now() + 3_600_000) },
      });
    const connect = await done("payment.connect", ANA.id, "https://kernyx.example/mp/conectar?t=token-da-ana");
    const ana = await as(ANA);
    const caio = await as(CAIO);
    const path = `/loja/kernyx/comando/${connect.id}`;
    expect((await (await ana.get(path, "application/json")).json()).link).toEqual({ href: "https://kernyx.example/mp/conectar?t=token-da-ana", label: "Abrir" });
    expect(await (await ana.get(path)).text()).toContain("token-da-ana");
    // Outro admin acompanha o comando, mas o link (que conectaria a loja em nome da Ana) não aparece.
    expect((await (await caio.get(path, "application/json")).json()).link).toBeNull();
    expect(await (await caio.get(path)).text()).not.toContain("token-da-ana");

    const announce = await done("product.announce", ANA.id, "https://discord.com/channels/100000000000000001/100000000000000002/100000000000000003");
    expect((await (await caio.get(`/loja/kernyx/comando/${announce.id}`, "application/json")).json()).link).toMatchObject({ href: expect.stringContaining("discord.com/channels/") });
    const elsewhere = await done("product.announce", ANA.id, "https://outro-site.example/channels/1/2/3");
    expect((await (await ana.get(`/loja/kernyx/comando/${elsewhere.id}`, "application/json")).json()).link).toBeNull();
    const noLink = await done("order.approve", ANA.id, "https://discord.com/channels/100000000000000001/100000000000000002/100000000000000003");
    expect((await (await ana.get(`/loja/kernyx/comando/${noLink.id}`, "application/json")).json()).link).toBeNull();
  });

  it("clique duplo (mesma chave) = um comando só", async () => {
    const order = await makeOrder(prisma, "200000000000000022");
    const bia = await as(BIA);
    const fields = { _csrf: bia.csrf, tipo: "order.approve", orderId: order.id, chave: "mesma-chave-123" };
    const first = await postForm(bia.painel, "/loja/kernyx/acao", bia.cookie, fields);
    const second = await postForm(bia.painel, "/loja/kernyx/acao", bia.cookie, fields);
    expect(first.headers.get("location")).toBe(second.headers.get("location"));
    expect(await prisma.dashboardCommand.count()).toBe(1);
  });

  it("ninguém decide o próprio pedido pelo painel (o botão nem aparece)", async () => {
    const order = await makeOrder(prisma, BIA.id);
    const bia = await as(BIA);
    const page = await (await bia.get(`/loja/kernyx/pedido/${order.id}`)).text();
    expect(page).toContain("Este pedido é seu");
    expect(page).not.toContain("Confirmar pagamento");
    const res = await bia.act({ tipo: "order.approve", orderId: order.id });
    expect(res.status).toBe(403);
    expect(await res.text()).toMatch(/pedido é seu/);
    expect(await prisma.dashboardCommand.count()).toBe(0);
  });

  it("a equipe não reembolsa (só admin); o admin pode, inclusive pedido do Mercado Pago", async () => {
    const order = await makeOrder(prisma, "200000000000000033", "DELIVERED", "MERCADO_PAGO");
    const bia = await as(BIA);
    expect(await (await bia.get(`/loja/kernyx/pedido/${order.id}`)).text()).not.toContain("Reembolsar pedido");
    expect((await bia.act({ tipo: "order.refund", orderId: order.id, restock: "nao" })).status).toBe(403);
    const ana = await as(ANA);
    expect(await (await ana.get(`/loja/kernyx/pedido/${order.id}`)).text()).toContain("Reembolsar pedido");
    expect((await ana.act({ tipo: "order.refund", orderId: order.id, restock: "sim", reason: "cliente desistiu" })).status).toBe(303);
    expect((await prisma.dashboardCommand.findFirstOrThrow()).payload).toMatchObject({ orderId: order.id, restock: true, reason: "cliente desistiu" });
  });

  it("pedido de outra loja não existe aqui; dados inválidos e ação desconhecida são recusados", async () => {
    const other = await makeOrder(lojab, "200000000000000044");
    const ana = await as(ANA);
    expect((await ana.act({ tipo: "order.approve", orderId: other.id })).status).toBe(404);
    expect((await ana.act({ tipo: "order.approve", orderId: "../../x" })).status).toBe(400);
    expect((await ana.act({ tipo: "apagar.tudo", orderId: other.id })).status).toBe(400);
    expect((await postForm(ana.painel, "/loja/kernyx/acao", ana.cookie, { _csrf: ana.csrf, tipo: "order.approve", orderId: other.id })).status).toBe(400); // sem chave
    expect(await prisma.dashboardCommand.count()).toBe(0);
    expect(await lojab.dashboardCommand.count()).toBe(0);
  });

  it("só quem pediu (ou um admin) acompanha o comando", async () => {
    const order = await makeOrder(prisma, "200000000000000055");
    const ana = await as(ANA);
    const location = (await ana.act({ tipo: "order.approve", orderId: order.id })).headers.get("location")!;
    const bia = await as(BIA);
    expect((await bia.get(location)).status).toBe(404);
    expect((await ana.get(location)).status).toBe(200);
  });

  it("ticket, cliente e avaliação mostram as ações e gravam o comando certo", async () => {
    const order = await makeOrder(prisma, "200000000000000066", "DELIVERED");
    const ticket = await prisma.ticket.create({ data: { userId: order.userId, orderId: order.id, reason: "delivery" } });
    const review = await prisma.review.create({ data: { orderId: order.id, userId: order.userId, rating: 2, comment: "ruim" } });
    const bia = await as(BIA);
    expect(await (await bia.get(`/loja/kernyx/ticket/${ticket.id}`)).text()).toContain("Assumir atendimento");
    expect(await (await bia.get("/loja/kernyx/cliente/200000000000000066")).text()).toContain("Bloquear cliente");
    expect(await (await bia.get("/loja/kernyx/avaliacoes")).text()).toContain("Ocultar");
    expect((await bia.act({ tipo: "ticket.claim", ticketId: ticket.id })).status).toBe(303);
    expect((await bia.act({ tipo: "customer.block", discordId: "200000000000000066", reason: "golpe" })).status).toBe(303);
    expect((await bia.act({ tipo: "review.hide", reviewId: review.id })).status).toBe(303);
    expect((await bia.act({ tipo: "customer.block", discordId: "200000000000000099" })).status).toBe(404); // não é cliente da loja
    expect((await prisma.dashboardCommand.findMany({ orderBy: { createdAt: "asc" } })).map((c) => c.type)).toEqual(["ticket.claim", "customer.block", "review.hide"]);
  });
});
