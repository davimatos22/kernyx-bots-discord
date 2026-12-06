// Fila do painel, edição (lado do bot, Discord simulado): produtos, estoque, categorias, cupons,
// configurações e PIX pelas mesmas funções do Discord; só admin; e o conteúdo sensível (chaves, foto,
// arquivo, chave PIX, conteúdo de entrega) não fica guardado na fila depois de usado.
import { ChannelType, PermissionFlagsBits } from "discord.js";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

vi.hoisted(() => {
  process.env.MODULES = "loja";
});

import { env } from "../../src/config/env.js";
import { prisma } from "../../src/database/client.js";
import { runDashboardCommand, sweepDashboardCommands } from "../../src/discord/dashboard-commands.js";
import { logger } from "../../src/lib/logger.js";
import type { CommandType } from "../../src/modules/dashboard-commands/command-types.js";
import { enqueueCommand } from "../../src/modules/dashboard-commands/command.service.js";
import { clearSettingsCache, getSettings, updateSettings } from "../../src/modules/settings/settings.service.js";
import { FakeDiscord } from "../fixtures/fake-discord.js";
import { createCategory, createProduct, hasDatabase, resetDatabase } from "./helpers.js";

const PNG_1PX = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=";

describe.skipIf(!hasDatabase)("fila do painel: edição no bot", () => {
  let fake: FakeDiscord;
  let seq = 0;
  let privateChannelId: string;

  beforeAll(() => {
    vi.spyOn(logger, "warn").mockImplementation((() => undefined) as never);
  });
  beforeEach(async () => {
    await resetDatabase();
    clearSettingsCache();
    fake = new FakeDiscord({ guildId: env.DISCORD_GUILD_ID, botId: env.DISCORD_CLIENT_ID });
    privateChannelId = fake.addChannel({
      name: "logs-privado",
      permission_overwrites: [{ id: env.DISCORD_GUILD_ID, type: 0, allow: "0", deny: String(PermissionFlagsBits.ViewChannel) }],
    }).id as string;
    fake.createClient();
    await updateSettings({ supportRoleId: fake.staffRoleId, adminRoleId: fake.adminRoleId, logChannelId: privateChannelId }, "teste");
  });
  afterAll(async () => {
    vi.restoreAllMocks();
    await resetDatabase();
    await prisma.$disconnect();
  });

  /** Grava e executa um comando; devolve como ele terminou. */
  async function run(type: CommandType, payload: Record<string, unknown>, by = fake.ownerId) {
    seq += 1;
    const { command } = await enqueueCommand({ type, payload: payload as never, requestedBy: by, requestKey: `edit-${seq}` });
    await runDashboardCommand(fake.client, command.id);
    return prisma.dashboardCommand.findUniqueOrThrow({ where: { id: command.id } });
  }

  it("cria, edita, completa a entrega e ativa um produto", async () => {
    const category = await createCategory();
    const created = await run("product.create", { name: "VIP Ouro", priceCents: 1990, categoryId: category.id, deliveryType: "TEXT", stockMode: "UNLIMITED" });
    expect(created.status).toBe("DONE");
    const productId = (created.result as { productId: string }).productId;
    expect(await prisma.product.findUniqueOrThrow({ where: { id: productId } })).toMatchObject({ name: "VIP Ouro", priceCents: 1990, active: false });

    // Sem o conteúdo de entrega, não ativa (mesma regra do Discord).
    expect((await run("product.active", { productId, active: true })).message).toMatch(/Conteúdo/);
    const content = await run("product.content", { productId, content: "CODIGO-SECRETO-123" });
    expect(content.status).toBe("DONE");
    expect(JSON.stringify(content.payload)).not.toContain("CODIGO-SECRETO-123");
    expect(content.payload).toEqual({ removido: true, productId });
    expect((await run("product.active", { productId, active: true })).status).toBe("DONE");
    expect((await run("product.update", { productId, name: "VIP Ouro 30 dias", priceCents: 2490, categoryId: category.id })).status).toBe("DONE");
    expect((await run("product.description", { productId, description: "Acesso por 30 dias." })).status).toBe("DONE");
    expect((await run("product.promo", { productId, promo: { priceCents: 1990, hours: 24 } })).message).toMatch(/Promoção ligada: R\$\s?19,90/);
    expect(await prisma.product.findUniqueOrThrow({ where: { id: productId } })).toMatchObject({
      name: "VIP Ouro 30 dias",
      priceCents: 2490,
      promoPriceCents: 1990,
      deliveryContent: "CODIGO-SECRETO-123",
      description: "Acesso por 30 dias.",
      active: true,
    });
  });

  it("só admin edita: a equipe é recusada pelo bot", async () => {
    const category = await createCategory();
    const done = await run("product.create", { name: "Teste", priceCents: 500, categoryId: category.id, deliveryType: "MANUAL", stockMode: "UNLIMITED" }, fake.staffId);
    expect(done.status).toBe("FAILED");
    expect(done.message).toMatch(/Só administradores/);
    expect(await prisma.product.count()).toBe(0);
  });

  it("estoque: contador e chaves (as chaves não ficam na fila)", async () => {
    const category = await createCategory();
    const counter = await createProduct({ categoryId: category.id, stockMode: "COUNTER", stockCount: 2 });
    expect((await run("stock.count", { productId: counter.id, count: 15 })).message).toMatch(/15 unidade/);
    const keyed = await createProduct({ categoryId: category.id, deliveryType: "KEY", stockMode: "ITEMS" });
    const keys = await run("stock.keys", { productId: keyed.id, keys: "AAAA-1111\nBBBB-2222\nAAAA-1111" });
    expect(keys.status).toBe("DONE");
    expect(keys.result).toEqual({ added: 2, ignored: 1 });
    expect(JSON.stringify(keys.payload)).not.toContain("AAAA-1111");
    expect(await prisma.stockItem.count({ where: { productId: keyed.id } })).toBe(2);
  });

  it("foto pelo painel fica guardada no canal de logs; o produto guarda o link", async () => {
    const category = await createCategory();
    const product = await createProduct({ categoryId: category.id });
    const done = await run("product.photo", { productId: product.id, photo: { contentType: "image/png", data: PNG_1PX }, url: null });
    expect(done.status).toBe("DONE");
    expect(done.payload).toEqual({ removido: true, productId: product.id });
    const stored = [...fake.messages.values()].find((m) => m.channel_id === privateChannelId && m.attachments.length > 0);
    expect(stored).toBeDefined();
    expect((await prisma.product.findUniqueOrThrow({ where: { id: product.id } })).imageUrl).toContain("/attachments/");
    // Sem foto e sem link: o produto fica sem foto.
    await run("product.photo", { productId: product.id, photo: null, url: null });
    expect((await prisma.product.findUniqueOrThrow({ where: { id: product.id } })).imageUrl).toBeNull();
  });

  it("cargo do produto: cargo vendável passa; cargo da equipe é recusado", async () => {
    const category = await createCategory();
    const product = await createProduct({ categoryId: category.id, deliveryType: "ROLE", stockMode: "UNLIMITED" });
    const ok = await run("product.role", { productId: product.id, roleId: fake.planRoleId, days: 30 });
    expect(ok.status).toBe("DONE");
    expect(await prisma.product.findUniqueOrThrow({ where: { id: product.id } })).toMatchObject({ deliveryRoleId: fake.planRoleId, roleDays: 30 });
    const staffRole = await run("product.role", { productId: product.id, roleId: fake.staffRoleId, days: null });
    expect(staffRole.status).toBe("FAILED");
    expect(staffRole.message).toMatch(/cargo da equipe/);
  });

  it("anunciar publica no canal e devolve o link; produto parado não é anunciado", async () => {
    const category = await createCategory();
    const product = await createProduct({ categoryId: category.id });
    const geral = fake.channelByName("geral")!.id as string;
    const done = await run("product.announce", { productId: product.id, channelId: geral, mention: null });
    expect(done.status).toBe("DONE");
    expect((done.result as { link: { href: string } }).link.href).toContain(`/channels/${env.DISCORD_GUILD_ID}/${geral}/`);
    await prisma.product.update({ where: { id: product.id }, data: { active: false } });
    expect((await run("product.announce", { productId: product.id, channelId: geral, mention: null })).message).toMatch(/Ative o produto/);
  });

  it("categorias e cupons", async () => {
    expect((await run("category.create", { name: "Contas", description: null, emoji: null, position: 1 })).status).toBe("DONE");
    const category = await prisma.category.findFirstOrThrow({ where: { name: "Contas" } });
    expect((await run("category.update", { categoryId: category.id, name: "Contas premium", description: "As melhores", emoji: null, position: 2, active: false })).status).toBe("DONE");
    expect(await prisma.category.findUniqueOrThrow({ where: { id: category.id } })).toMatchObject({ name: "Contas premium", active: false, position: 2 });
    expect((await run("category.delete", { categoryId: category.id })).status).toBe("DONE");

    const coupon = await run("coupon.create", { code: "bemvindo10", type: "PERCENT", value: 10, minOrderCents: 0, maxUses: null, perUserLimit: 1, validDays: 30 });
    expect(coupon.message).toMatch(/BEMVINDO10/);
    const saved = await prisma.coupon.findUniqueOrThrow({ where: { code: "BEMVINDO10" } });
    expect((await run("coupon.active", { couponId: saved.id, active: false })).status).toBe("DONE");
    expect((await prisma.coupon.findUniqueOrThrow({ where: { id: saved.id } })).active).toBe(false);
    expect((await run("coupon.create", { code: "BEMVINDO10", type: "FIXED", value: 500, minOrderCents: 0, maxUses: null, perUserLimit: null, validDays: null })).message).toMatch(/Já existe/);
    expect((await run("coupon.delete", { couponId: saved.id })).status).toBe("DONE");
    expect(await prisma.coupon.count()).toBe(0);
  });

  it("configurações: as mesmas conferências do /config", async () => {
    const geral = fake.channelByName("geral")!.id as string;
    // Canal de logs visível para todos: recusado (lá aparecem nomes de pagadores).
    expect((await run("settings.channels", { logChannelId: geral })).message).toMatch(/visível para todos/);
    expect((await run("settings.channels", { storeChannelId: geral, reviewsChannelId: geral })).status).toBe("DONE");
    expect(await getSettings()).toMatchObject({ storeChannelId: geral, reviewsChannelId: geral, logChannelId: privateChannelId });
    expect((await run("settings.orders", { orderExpirationMinutes: 30, reminderMinutesBefore: 40, paymentAlertMinutes: 0, paymentTimeoutHours: 0, cartReminderHours: 0 })).message).toMatch(
      /precisa acontecer antes/,
    );
    expect((await run("settings.orders", { orderExpirationMinutes: 90, reminderMinutesBefore: 15, paymentAlertMinutes: 20, paymentTimeoutHours: 24, cartReminderHours: 3 })).status).toBe("DONE");
    expect(await getSettings()).toMatchObject({ orderExpirationMinutes: 90, reminderMinutesBefore: 15, paymentTimeoutHours: 24, cartReminderHours: 3 });
    expect((await run("settings.roles", { customerRoleId: fake.planRoleId, supportRoleId: null })).status).toBe("DONE");
    expect(await getSettings()).toMatchObject({ customerRoleId: fake.planRoleId, supportRoleId: null });
    expect((await run("settings.roles", { customerRoleId: fake.adminRoleId })).status).toBe("FAILED");

    const messages = await run("settings.messages", { storeTitle: "Loja do Teste", storeDescription: "Tudo no PIX", storeFooter: null, storeColor: "#22AA88", storeImageUrl: null });
    expect(messages.status).toBe("DONE");
    expect(await getSettings()).toMatchObject({ storeTitle: "Loja do Teste", storeColor: "#22AA88" });
    const panel = await run("store.publishPanel", {});
    expect(panel.status).toBe("DONE");
    expect((await getSettings()).storePanelMessageId).not.toBeNull();
  });

  it("tickets: trocar só a categoria; desligar carrinhos guarda a categoria dos pedidos escolhida junto", async () => {
    const tickets = fake.addChannel({ name: "Tickets", type: ChannelType.GuildCategory }).id as string;
    const orders = fake.addChannel({ name: "Pedidos", type: ChannelType.GuildCategory }).id as string;
    expect((await run("settings.tickets", { ticketCategoryId: tickets })).status).toBe("DONE");
    expect(await getSettings()).toMatchObject({ ticketCategoryId: tickets, ticketInactivityHours: 48 });
    expect((await run("settings.carts", { cartCategoryId: null, orderCategoryId: orders })).status).toBe("DONE");
    expect(await getSettings()).toMatchObject({ cartCategoryId: null, orderCategoryId: orders });
  });

  it("bloquear cliente que apagou a conta mantém o nome guardado", async () => {
    await prisma.user.create({ data: { discordId: fake.customerId, username: "cliente-antigo" } });
    // Conta apagada: o Discord responde "Unknown User" e o bot não tem mais a pessoa na memória.
    fake.client.users.cache.delete(fake.customerId);
    fake.failures.push({ method: "GET", path: new RegExp(`^/users/${fake.customerId}$`), status: 404, code: 10013 });
    expect((await run("customer.block", { discordId: fake.customerId, reason: "golpe" }, fake.staffId)).status).toBe("DONE");
    expect(await prisma.user.findUniqueOrThrow({ where: { discordId: fake.customerId } })).toMatchObject({ username: "cliente-antigo" });
  });

  it("chave PIX: salva normalizada, avisa a equipe com a chave mascarada e não fica na fila", async () => {
    const done = await run("payment.pix", { type: "cpf", key: "529.982.247-25", name: "Loja Teste", city: "Sao Paulo" });
    expect(done.status).toBe("DONE");
    expect(await getSettings()).toMatchObject({ pixKey: "52998224725", pixKeyType: "cpf", pixMerchantName: "Loja Teste" });
    expect(JSON.stringify(done.payload)).not.toContain("52998224725");
    const staffMessages = JSON.stringify([...fake.messages.values()].filter((m) => m.channel_id === privateChannelId));
    expect(staffMessages).not.toContain("52998224725");
    expect(staffMessages).toContain("5299•••4725");
    // Mercado Pago sem conta conectada: recusado, sem trocar o modo.
    expect((await run("payment.mode", { mode: "mercado_pago" })).status).toBe("FAILED");
    expect((await getSettings()).paymentMode).toBe("pix_manual");
  });

  it("comando com chaves que venceu sem rodar: as chaves somem da fila", async () => {
    const category = await createCategory();
    const keyed = await createProduct({ categoryId: category.id, deliveryType: "KEY", stockMode: "ITEMS" });
    const { command } = await enqueueCommand({ type: "stock.keys", payload: { productId: keyed.id, keys: "ZZZZ-9999" }, requestedBy: fake.ownerId, requestKey: "vence-1" });
    await prisma.dashboardCommand.update({ where: { id: command.id }, data: { expiresAt: new Date(Date.now() - 1000) } });
    await sweepDashboardCommands(fake.client);
    const expired = await prisma.dashboardCommand.findUniqueOrThrow({ where: { id: command.id } });
    expect(expired.status).toBe("EXPIRED");
    expect(JSON.stringify(expired.payload)).not.toContain("ZZZZ-9999");
    expect(await prisma.stockItem.count()).toBe(0);
  });
});
