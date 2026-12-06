// Painel, Fase 2: telas de leitura (pedidos, CSV, produtos, estoque, cupons, clientes, avaliações, tickets,
// registro) com isolamento entre lojas pelos ids internos, conteúdo entregue sempre escondido e chaves do
// estoque mascaradas ("mostrar" só admin e registrado).
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { prisma } from "../../src/database/client.js";
import type { PrismaClient } from "../../src/generated/prisma/client.js";
import { hasDatabase, resetDatabase } from "./helpers.js";
import { csrfFrom, fakeAccess, fakeOAuth, loginAs, type Painel, postForm, prepareClientStore, startPainel } from "./painel-helpers.js";

const ANA = { id: "300000000000000101", username: "Ana" };
const BIA = { id: "300000000000000102", username: "Bia" };

type Db = PrismaClient | typeof prisma;

/** Um pedido com um item, de um cliente, direto no banco da loja. */
async function makeOrder(db: Db, input: { code: string; status: "PENDING" | "WAITING_PAYMENT" | "PAID" | "DELIVERED"; customer: string; coupon?: string }) {
  const user = await db.user.upsert({
    where: { discordId: input.customer },
    create: { discordId: input.customer, username: `cliente-${input.customer.slice(-3)}` },
    update: {},
  });
  const category = await db.category.create({ data: { name: `Cat ${input.code}` } });
  const product = await db.product.create({
    data: { name: `Produto ${input.code}`, priceCents: 2500, categoryId: category.id, deliveryType: "TEXT", deliveryContent: "LINK-SECRETO-DA-ENTREGA", stockMode: "UNLIMITED" },
  });
  return db.order.create({
    data: {
      code: input.code,
      userId: user.id,
      customerName: user.username,
      status: input.status,
      subtotalCents: 2500,
      totalCents: 2500,
      couponCode: input.coupon ?? null,
      expiresAt: new Date(Date.now() + 3_600_000),
      paidAt: input.status === "PAID" || input.status === "DELIVERED" ? new Date() : null,
      deliveryInfo: "CHAVE-ENTREGUE-SECRETA",
      items: { create: [{ productId: product.id, productName: product.name, unitPriceCents: 2500, quantity: 1, totalCents: 2500, deliveryType: "TEXT" }] },
    },
  });
}

describe.skipIf(!hasDatabase)("painel: telas de leitura", () => {
  let lojab: PrismaClient;
  const painels: Painel[] = [];

  /** Painel com a pessoa logada (Ana = admin da central; Bia = equipe da central; nenhuma é da loja B). */
  async function as(user: typeof ANA) {
    const painel = await startPainel({
      oauth: fakeOAuth(user),
      access: fakeAccess({ [`${ANA.id}:kernyx`]: "admin", [`${BIA.id}:kernyx`]: "staff" }),
    });
    painels.push(painel);
    const cookie = await loginAs(painel);
    const get = (path: string) => fetch(`${painel.base}${path}`, { headers: { cookie } });
    return { painel, cookie, get };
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

  it("pedidos: filtra por situação, código e cliente; o detalhe mostra itens e valores, nunca o que foi entregue", async () => {
    const paid = await makeOrder(prisma, { code: "PED-AAAA1111", status: "DELIVERED", customer: "200000000000000011", coupon: "VALE10" });
    await makeOrder(prisma, { code: "PED-BBBB2222", status: "WAITING_PAYMENT", customer: "200000000000000022" });
    const { get } = await as(BIA);

    const waiting = await (await get("/loja/kernyx/pedidos?status=WAITING_PAYMENT")).text();
    expect(waiting).toContain("PED-BBBB2222");
    expect(waiting).not.toContain("PED-AAAA1111");
    expect(await (await get("/loja/kernyx/pedidos?codigo=aaaa")).text()).toContain("PED-AAAA1111");
    expect(await (await get("/loja/kernyx/pedidos?cliente=200000000000000022")).text()).not.toContain("PED-AAAA1111");
    expect(await (await get("/loja/kernyx/pedidos?cupom=vale10")).text()).toContain("PED-AAAA1111");

    const detail = await get(`/loja/kernyx/pedido/${paid.id}`);
    expect(detail.status).toBe(200);
    const page = await detail.text();
    expect(page).toContain("Produto PED-AAAA1111");
    expect(page).toMatch(/R\$\s25,00/); // valores em reais, formatados
    expect(page).not.toContain("CHAVE-ENTREGUE-SECRETA");
    expect(page).not.toContain("LINK-SECRETO-DA-ENTREGA");
  });

  it("isolamento: pedido, produto e ticket de outra loja não abrem pela URL da sua loja", async () => {
    const other = await makeOrder(lojab, { code: "PED-LOJAB001", status: "PAID", customer: "200000000000000033" });
    const product = await lojab.product.findFirstOrThrow();
    const ticket = await lojab.ticket.create({ data: { userId: other.userId, reason: "payment" } });
    const { get } = await as(ANA);
    expect((await get(`/loja/kernyx/pedido/${other.id}`)).status).toBe(404);
    expect((await get(`/loja/kernyx/produto/${product.id}`)).status).toBe(404);
    expect((await get(`/loja/kernyx/ticket/${ticket.id}`)).status).toBe(404);
    expect((await get(`/loja/kernyx/estoque/${product.id}`)).status).toBe(404);
    expect((await get(`/loja/lojab/pedido/${other.id}`)).status).toBe(403);
    expect(await (await get("/loja/kernyx/pedidos")).text()).not.toContain("PED-LOJAB001");
  });

  it("planilha: o admin baixa o CSV da loja; a equipe não", async () => {
    await makeOrder(prisma, { code: "PED-CSV00001", status: "DELIVERED", customer: "200000000000000044" });
    const admin = await as(ANA);
    const csv = await admin.get("/loja/kernyx/pedidos.csv?periodo=30d");
    expect(csv.status).toBe(200);
    expect(csv.headers.get("content-type")).toMatch(/text\/csv/);
    expect(csv.headers.get("content-disposition")).toMatch(/attachment/);
    expect(await csv.text()).toContain("PED-CSV00001");
    const staff = await as(BIA);
    expect((await staff.get("/loja/kernyx/pedidos.csv")).status).toBe(403);
  });

  it("estoque: chaves mascaradas; só o admin abre e mostra, e mostrar fica registrado", async () => {
    const category = await prisma.category.create({ data: { name: "Jogos" } });
    const product = await prisma.product.create({ data: { name: "Chave Steam", priceCents: 5000, categoryId: category.id, deliveryType: "KEY", stockMode: "ITEMS" } });
    await prisma.stockItem.create({ data: { productId: product.id, content: "ABCD-1234-EFGH-5678" } });

    const staff = await as(BIA);
    expect((await staff.get(`/loja/kernyx/estoque/${product.id}`)).status).toBe(403);
    const staffCsrf = await csrfFrom(staff.painel, staff.cookie);
    expect((await postForm(staff.painel, `/loja/kernyx/estoque/${product.id}/mostrar`, staff.cookie, { _csrf: staffCsrf })).status).toBe(403);

    const admin = await as(ANA);
    const masked = await (await admin.get(`/loja/kernyx/estoque/${product.id}`)).text();
    expect(masked).toContain("ABCD…5678");
    expect(masked).not.toContain("ABCD-1234-EFGH-5678");
    expect((await postForm(admin.painel, `/loja/kernyx/estoque/${product.id}/mostrar`, admin.cookie, {})).status).toBe(403);
    expect(await prisma.auditLog.count({ where: { type: "stock.keys_revealed" } })).toBe(0);

    const csrf = await csrfFrom(admin.painel, admin.cookie);
    const shown = await postForm(admin.painel, `/loja/kernyx/estoque/${product.id}/mostrar`, admin.cookie, { _csrf: csrf });
    expect(shown.status).toBe(200);
    expect(await shown.text()).toContain("ABCD-1234-EFGH-5678");
    const log = await prisma.auditLog.findFirstOrThrow({ where: { type: "stock.keys_revealed" } });
    expect(log.actorId).toBe(ANA.id);
    expect(log.targetId).toBe(product.id);
  });

  it("produto: a página mostra preço e estoque, mas não o conteúdo da entrega", async () => {
    const order = await makeOrder(prisma, { code: "PED-PROD0001", status: "PAID", customer: "200000000000000055" });
    const item = await prisma.orderItem.findFirstOrThrow({ where: { orderId: order.id } });
    const { get } = await as(BIA);
    const page = await (await get(`/loja/kernyx/produto/${item.productId}`)).text();
    expect(page).toContain("Produto PED-PROD0001");
    expect(page).toContain("fica escondido no painel");
    expect(page).not.toContain("LINK-SECRETO-DA-ENTREGA");
    expect(await (await get("/loja/kernyx/produtos")).text()).toContain("Produto PED-PROD0001");
  });

  it("cupons, registro e sorteios são só do admin; clientes, avaliações e tickets abrem para a equipe", async () => {
    const order = await makeOrder(prisma, { code: "PED-PESS0001", status: "DELIVERED", customer: "200000000000000066" });
    await prisma.coupon.create({ data: { code: "PROMO15", type: "PERCENT", value: 15 } });
    await prisma.review.create({ data: { orderId: order.id, userId: order.userId, rating: 5, comment: "Muito bom!" } });
    const ticket = await prisma.ticket.create({ data: { userId: order.userId, orderId: order.id, reason: "delivery", description: "Não chegou" } });
    await prisma.auditLog.create({ data: { type: "order.paid", actorId: ANA.id, targetType: "order", targetId: order.id, data: { summary: "Pagamento confirmado." } } });

    const staff = await as(BIA);
    for (const path of ["/loja/kernyx/cupons", "/loja/kernyx/registro", "/loja/kernyx/sorteios"]) {
      expect((await staff.get(path)).status, path).toBe(403);
    }
    expect(await (await staff.get("/loja/kernyx/clientes")).text()).toContain("cliente-066");
    expect((await staff.get("/loja/kernyx/cliente/200000000000000066")).status).toBe(200);
    expect(await (await staff.get("/loja/kernyx/avaliacoes")).text()).toContain("Muito bom!");
    expect(await (await staff.get("/loja/kernyx/tickets")).text()).toContain(`#${String(ticket.number).padStart(4, "0")}`);
    expect(await (await staff.get(`/loja/kernyx/ticket/${ticket.id}`)).text()).toContain("Não chegou");
    // A linha do tempo do pedido usa o registro da loja.
    expect(await (await staff.get(`/loja/kernyx/pedido/${order.id}`)).text()).toContain("Pagamento confirmado.");

    const admin = await as(ANA);
    expect(await (await admin.get("/loja/kernyx/cupons")).text()).toContain("PROMO15");
    expect(await (await admin.get("/loja/kernyx/registro")).text()).toContain("Pagamento confirmado.");
    expect((await admin.get("/loja/kernyx/sorteios")).status).toBe(200);
  });
});
