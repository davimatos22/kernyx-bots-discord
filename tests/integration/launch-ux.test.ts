// Experiência do lojista no lançamento: o instalador deixa uma categoria pronta (o primeiro produto
// não empaca), o bot sabe dizer se alguém já consegue pagar, e os textos não prometem o que o PIX
// manual não cumpre ("na hora") nem mandam o lojista a lugares que só o Kernyx acessa.
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { env } from "../../src/config/env.js";
import { prisma } from "../../src/database/client.js";
import { specialPermissionHint } from "../../src/discord/kernyx-link.js";
import { setupStore } from "../../src/discord/setup.js";
import { ORDER_STATUS_LABELS } from "../../src/modules/orders/order-status.js";
import { paymentsReady } from "../../src/modules/payments/integration.js";
import { clearSettingsCache, updateSettings } from "../../src/modules/settings/settings.service.js";
import { settingsSchema } from "../../src/modules/settings/settings.definitions.js";
import { FakeDiscord } from "../fixtures/fake-discord.js";
import { hasDatabase, resetDatabase } from "./helpers.js";

describe("textos do lançamento", () => {
  it("o pagamento que não foi encontrado tem nome claro", () => {
    expect(ORDER_STATUS_LABELS.FAILED).toBe("❌ Pagamento não confirmado");
  });

  it("a descrição padrão da loja não promete entrega 'na hora' (no PIX manual depende da conferência)", () => {
    const defaults = settingsSchema.parse({});
    expect(defaults.storeDescription).not.toMatch(/na hora/);
  });

  it("permissão especial do bot: o lojista é mandado ao suporte do Kernyx, não ao Developer Portal", () => {
    expect(specialPermissionHint("Server Members Intent", { client: true })).toMatch(/suporte do Kernyx/);
    expect(specialPermissionHint("Server Members Intent", { client: true })).not.toMatch(/Developer Portal/);
    expect(specialPermissionHint("Server Members Intent", { client: false })).toMatch(/Developer Portal/);
  });
});

describe.skipIf(!hasDatabase)("instalação e pagamento (banco)", () => {
  let fake: FakeDiscord;

  beforeEach(async () => {
    await resetDatabase();
    clearSettingsCache();
    fake = new FakeDiscord({ guildId: env.DISCORD_GUILD_ID, botId: env.DISCORD_CLIENT_ID });
    fake.createClient();
  });
  afterAll(async () => {
    await resetDatabase();
    await prisma.$disconnect();
  });

  it("/config instalar deixa a categoria \"Produtos\" pronta (uma só, mesmo instalando de novo)", async () => {
    await setupStore(fake.guild, fake.ownerId);
    await setupStore(fake.guild, fake.ownerId);
    const categories = await prisma.category.findMany();
    expect(categories.map((c) => c.name)).toEqual(["Produtos"]);
  });

  it("/config instalar com o Discord falhando ao buscar um canal configurado: não cria um segundo canal", async () => {
    const storeChannelId = "1500000000000000077";
    await updateSettings({ storeChannelId }, "teste");
    fake.failures.push({ method: "GET", path: new RegExp(`^/channels/${storeChannelId}$`), status: 500 });
    const before = fake.textChannels().length;
    await expect(setupStore(fake.guild, fake.ownerId)).rejects.toThrow(/tente de novo/i);
    expect(fake.textChannels().length).toBe(before);
  });

  it("sabe dizer quando ninguém consegue pagar ainda (modo Mercado Pago sem conta conectada)", async () => {
    await updateSettings({ paymentMode: "mercado_pago" }, "teste");
    expect(await paymentsReady()).toBe(false);
    await updateSettings({ paymentMode: "pix_manual" }, "teste");
    expect(await paymentsReady()).toBe(true); // os testes têm uma chave PIX de exemplo
  });
});
