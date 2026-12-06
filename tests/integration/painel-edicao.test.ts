// Painel, Fase 4: edição pela fila (lado do painel). Só admin vê e usa os formulários; preço em reais vira
// centavos; dados inválidos voltam com a mensagem do bot; item de outra loja não existe aqui; arquivos vão
// pelo endereço com corpo maior; a configuração manda só o que mudou; nada de conteúdo de entrega ou chave
// PIX inteira nas páginas.
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { prisma } from "../../src/database/client.js";
import type { PrismaClient } from "../../src/generated/prisma/client.js";
import type { GuildDirectory } from "../../src/painel/guild-directory.js";
import { expireAllStoreCommands } from "../../src/painel/maintenance.js";
import { hasDatabase, resetDatabase } from "./helpers.js";
import { csrfFrom, fakeAccess, fakeOAuth, loginAs, type Painel, postForm, prepareClientStore, startPainel } from "./painel-helpers.js";

const ANA = { id: "300000000000000101", username: "Ana" };
const BIA = { id: "300000000000000102", username: "Bia" };
const GERAL = "400000000000000001";
const LOGS = "400000000000000002";
const CATEGORIA = "400000000000000003";
const VIP = "400000000000000010";

const directory: GuildDirectory = {
  lookup: async () => ({
    roles: [{ id: VIP, name: "VIP", managed: false, position: 2 }],
    channels: [
      { id: CATEGORIA, name: "Compras", kind: "category", parent: null },
      { id: GERAL, name: "geral", kind: "text", parent: null },
      { id: LOGS, name: "logs", kind: "text", parent: "Equipe" },
    ],
  }),
};

describe.skipIf(!hasDatabase)("painel: edição pela fila", () => {
  let lojab: PrismaClient;
  const painels: Painel[] = [];

  async function as(user: typeof ANA) {
    const painel = await startPainel({
      oauth: fakeOAuth(user),
      access: fakeAccess({ [`${ANA.id}:kernyx`]: "admin", [`${BIA.id}:kernyx`]: "staff" }),
      directory,
    });
    painels.push(painel);
    const cookie = await loginAs(painel);
    const csrf = await csrfFrom(painel, cookie);
    const key = () => `chave-${Math.random().toString(36).slice(2)}`;
    const act = (fields: Record<string, string>, path = "/loja/kernyx/acao") => postForm(painel, path, cookie, { _csrf: csrf, chave: key(), ...fields });
    const get = (path: string) => fetch(`${painel.base}${path}`, { headers: { cookie } });
    return { act, get };
  }

  const lastCommand = () => prisma.dashboardCommand.findFirstOrThrow({ orderBy: { createdAt: "desc" } });

  async function product(data: Partial<{ deliveryType: "TEXT" | "KEY" | "ROLE"; stockMode: "UNLIMITED" | "ITEMS"; deliveryContent: string }> = {}) {
    const category = await prisma.category.create({ data: { name: `Cat ${Math.random()}` } });
    return prisma.product.create({
      data: { name: "VIP Ouro", priceCents: 2500, categoryId: category.id, deliveryType: data.deliveryType ?? "TEXT", stockMode: data.stockMode ?? "UNLIMITED", deliveryContent: data.deliveryContent ?? null },
    });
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

  it("o admin vê os formulários e cria um produto (preço em reais vira centavos); a equipe não", async () => {
    const p = await product({ deliveryContent: "CONTEUDO-SECRETO-ABC" });
    const ana = await as(ANA);
    const page = await (await ana.get(`/loja/kernyx/produto/${p.id}`)).text();
    expect(page).toContain("Editar produto");
    expect(page).toContain("O que o cliente recebe");
    expect(page).not.toContain("CONTEUDO-SECRETO-ABC");
    expect(await (await ana.get("/loja/kernyx/produtos")).text()).toContain('value="product.create"');

    const res = await ana.act({ tipo: "product.create", name: "VIP Prata", price: "19,90", categoryId: p.categoryId!, deliveryType: "KEY", stockMode: "UNLIMITED" });
    expect(res.status).toBe(303);
    // Entrega por chave usa sempre a lista de chaves (como no Discord).
    expect((await lastCommand()).payload).toMatchObject({ name: "VIP Prata", priceCents: 1990, deliveryType: "KEY", stockMode: "ITEMS" });

    const bad = await ana.act({ tipo: "product.create", name: "X", price: "abc", categoryId: p.categoryId!, deliveryType: "TEXT", stockMode: "UNLIMITED" });
    expect(bad.status).toBe(400);
    expect(await bad.text()).toMatch(/nome do produto deve ter de 2 a 80/);

    const bia = await as(BIA);
    const staffPage = await (await bia.get(`/loja/kernyx/produto/${p.id}`)).text();
    expect(staffPage).not.toContain("Editar produto");
    expect(await (await bia.get("/loja/kernyx/produtos")).text()).not.toContain('value="product.create"');
    expect((await bia.act({ tipo: "product.update", productId: p.id, name: "Hack", price: "1,00", categoryId: p.categoryId! })).status).toBe(403);
    expect(await prisma.dashboardCommand.count()).toBe(1);
  });

  it("produto, categoria e cupom de outra loja não existem aqui", async () => {
    const otherCategory = await lojab.category.create({ data: { name: "Da loja B" } });
    const other = await lojab.product.create({ data: { name: "Da loja B", priceCents: 100, categoryId: otherCategory.id, deliveryType: "MANUAL", stockMode: "UNLIMITED" } });
    const otherCoupon = await lojab.coupon.create({ data: { code: "LOJAB", type: "PERCENT", value: 10 } });
    const ana = await as(ANA);
    expect((await ana.act({ tipo: "product.active", productId: other.id, active: "sim" })).status).toBe(404);
    expect((await ana.act({ tipo: "category.delete", categoryId: otherCategory.id })).status).toBe(404);
    expect((await ana.act({ tipo: "coupon.delete", couponId: otherCoupon.id })).status).toBe(404);
    const mine = await product();
    expect((await ana.act({ tipo: "product.variants", productId: mine.id, variantIds: other.id })).status).toBe(404);
    expect(await prisma.dashboardCommand.count()).toBe(0);
  });

  it("arquivos e chaves vão pelo endereço com corpo maior; o normal recusa corpo grande", async () => {
    const keyed = await product({ deliveryType: "KEY", stockMode: "ITEMS" });
    const ana = await as(ANA);
    expect(await (await ana.get(`/loja/kernyx/estoque/${keyed.id}`)).text()).toContain("Adicionar chaves");
    const many = Array.from({ length: 4000 }, (_, i) => `CHAVE-${String(i).padStart(6, "0")}-XXXXXXXXXXXX`).join("\n");
    expect((await ana.act({ tipo: "stock.keys", productId: keyed.id, keys: many })).status).toBe(413);
    expect((await ana.act({ tipo: "stock.keys", productId: keyed.id, keys: many }, "/loja/kernyx/acao/envio")).status).toBe(303);
    expect((await lastCommand()).type).toBe("stock.keys");

    const photo = await ana.act(
      { tipo: "product.photo", productId: keyed.id, photo: "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=", url: "" },
      "/loja/kernyx/acao/envio",
    );
    expect(photo.status).toBe(303);
    expect((await lastCommand()).payload).toMatchObject({ productId: keyed.id, photo: { contentType: "image/png" }, url: null });
    const notImage = await ana.act({ tipo: "product.photo", productId: keyed.id, photo: "data:text/html;base64,PHNjcmlwdD4=", url: "" }, "/loja/kernyx/acao/envio");
    expect(notImage.status).toBe(400);
    expect(await notImage.text()).toMatch(/PNG, JPG, GIF ou WEBP/);
  });

  it("configurações: só admin; PIX só mascarado; manda só o que mudou", async () => {
    await prisma.setting.createMany({
      data: [
        { key: "pixKey", value: "52998224725" },
        { key: "pixKeyType", value: "cpf" },
        { key: "pixMerchantName", value: "Loja Teste" },
        { key: "pixMerchantCity", value: "Sao Paulo" },
        { key: "logChannelId", value: LOGS },
      ],
    });
    const bia = await as(BIA);
    expect((await bia.get("/loja/kernyx/configuracoes")).status).toBe(403);
    const ana = await as(ANA);
    const page = await (await ana.get("/loja/kernyx/configuracoes")).text();
    expect(page).toContain("5299•••4725");
    expect(page).not.toContain("52998224725");
    expect(page).toContain("#geral");
    expect(page).toContain("@VIP");

    // O canal de logs não mudou: só o da loja vai para o bot.
    expect((await ana.act({ tipo: "settings.channels", storeChannelId: GERAL, logChannelId: LOGS, reviewsChannelId: "" })).status).toBe(303);
    expect((await lastCommand()).payload).toEqual({ storeChannelId: GERAL });
    const same = await ana.act({ tipo: "settings.channels", storeChannelId: "", logChannelId: LOGS, reviewsChannelId: "", voltar: "/loja/kernyx/configuracoes" });
    expect(same.status).toBe(400);
    const sameText = await same.text();
    expect(sameText).toMatch(/Nada mudou/);
    // O aviso volta para a tela da ação (não para a lista de lojas).
    expect(sameText).toContain('href="/loja/kernyx/configuracoes"');

    expect((await ana.act({ tipo: "settings.orders", orderExpirationMinutes: "10", reminderMinutesBefore: "5", paymentAlertMinutes: "0", paymentTimeoutHours: "0", cartReminderHours: "0" })).status).toBe(400);
    expect((await ana.act({ tipo: "payment.pix", type: "cpf", key: "111.111.111-11", name: "Loja", city: "Rio" })).status).toBe(400);
    expect((await ana.act({ tipo: "payment.pix", type: "cpf", key: "529.982.247-25", name: "Loja Nova", city: "Rio" })).status).toBe(303);
    expect((await lastCommand()).payload).toMatchObject({ type: "cpf", key: "52998224725", name: "Loja Nova" });
  });

  it("categoria com produto removido não oferece \"Apagar\" (o bot recusaria); cargo da equipe não aparece para vender", async () => {
    const category = await prisma.category.create({ data: { name: "Antiga" } });
    await prisma.product.create({ data: { name: "Removido", priceCents: 100, categoryId: category.id, deliveryType: "MANUAL", stockMode: "UNLIMITED", archivedAt: new Date() } });
    const empty = await prisma.category.create({ data: { name: "Vazia" } });
    const ana = await as(ANA);
    const page = await (await ana.get("/loja/kernyx/categorias")).text();
    expect(page).toContain(`name="categoryId" value="${empty.id}"`);
    const deletes = [...page.matchAll(/value="category\.delete"[\s\S]*?name="categoryId" value="([^"]+)"/g)].map((m) => m[1]);
    expect(deletes).toContain(empty.id);
    expect(deletes).not.toContain(category.id);
    expect(page).toContain("Com produtos (inclusive removidos)");

    const STAFF_ROLE = "400000000000000011";
    await prisma.setting.create({ data: { key: "supportRoleId", value: STAFF_ROLE } });
    const roleDirectory: GuildDirectory = {
      lookup: async () => ({
        roles: [
          { id: VIP, name: "VIP", managed: false, position: 2 },
          { id: STAFF_ROLE, name: "Suporte", managed: false, position: 3 },
        ],
        channels: [],
      }),
    };
    const painel = await startPainel({ oauth: fakeOAuth(ANA), access: fakeAccess({ [`${ANA.id}:kernyx`]: "admin" }), directory: roleDirectory });
    painels.push(painel);
    const cookie = await loginAs(painel);
    const role = await prisma.product.create({ data: { name: "Cargo", priceCents: 100, categoryId: empty.id, deliveryType: "ROLE", stockMode: "UNLIMITED" } });
    const product = await (await fetch(`${painel.base}/loja/kernyx/produto/${role.id}`, { headers: { cookie } })).text();
    expect(product).toContain("@VIP");
    expect(product).not.toContain("@Suporte");
  });

  it("mesma chave com outro valor (voltar no navegador e mudar) vira outro comando; tickets mandam só a categoria", async () => {
    const counter = await prisma.product.create({
      data: { name: "Contador", priceCents: 100, categoryId: (await prisma.category.create({ data: { name: "C" } })).id, deliveryType: "MANUAL", stockMode: "COUNTER" },
    });
    const ana = await as(ANA);
    await ana.act({ tipo: "stock.count", productId: counter.id, count: "10", chave: "mesma-chave-abc" });
    await ana.act({ tipo: "stock.count", productId: counter.id, count: "10", chave: "mesma-chave-abc" });
    await ana.act({ tipo: "stock.count", productId: counter.id, count: "20", chave: "mesma-chave-abc" });
    expect((await prisma.dashboardCommand.findMany({ orderBy: { createdAt: "asc" } })).map((c) => (c.payload as { count: number }).count)).toEqual([10, 20]);

    expect((await ana.act({ tipo: "settings.tickets", ticketCategoryId: CATEGORIA, ticketInactivityHours: "48" })).status).toBe(303);
    expect((await prisma.dashboardCommand.findFirstOrThrow({ where: { type: "settings.tickets" } })).payload).toEqual({ ticketCategoryId: CATEGORIA });
  });

  it("o painel também vence os comandos parados de uma loja com o bot desligado e apaga o conteúdo sensível", async () => {
    const category = await lojab.category.create({ data: { name: "K" } });
    const keyed = await lojab.product.create({ data: { name: "Chaves", priceCents: 100, categoryId: category.id, deliveryType: "KEY", stockMode: "ITEMS" } });
    const command = await lojab.dashboardCommand.create({
      data: { type: "stock.keys", payload: { productId: keyed.id, keys: "SEGREDO-123" }, requestedBy: ANA.id, requestKey: "parado-1", expiresAt: new Date(Date.now() - 1000) },
    });
    await expireAllStoreCommands();
    const after = await lojab.dashboardCommand.findUniqueOrThrow({ where: { id: command.id } });
    expect(after.status).toBe("EXPIRED");
    expect(JSON.stringify(after.payload)).not.toContain("SEGREDO-123");
  });

  it("cupom em reais vira centavos; a página de cupons mostra ligar, desligar e apagar só ao admin", async () => {
    const ana = await as(ANA);
    expect((await ana.act({ tipo: "coupon.create", code: "DEZ", type: "FIXED", value: "5,00", minOrder: "30,00", maxUses: "", perUserLimit: "1", validDays: "" })).status).toBe(303);
    expect((await lastCommand()).payload).toEqual({ code: "DEZ", type: "FIXED", value: 500, minOrderCents: 3000, maxUses: null, perUserLimit: 1, validDays: null });
    await prisma.coupon.create({ data: { code: "BEMVINDO", type: "PERCENT", value: 10 } });
    expect(await (await ana.get("/loja/kernyx/cupons")).text()).toContain("Desligar");
    expect(await (await ana.get("/loja/kernyx/categorias")).text()).toContain("Nova categoria");
  });
});
