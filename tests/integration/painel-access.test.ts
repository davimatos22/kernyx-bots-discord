// Conferência de acesso do painel contra o Discord simulado: com o token do bot da loja, o painel lê o
// dono, os cargos e o membro, e aplica a mesma regra do bot (admin, equipe ou nada).
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { env } from "../../src/config/env.js";
import { prisma } from "../../src/database/client.js";
import { AccessUnavailableError, BotNotInGuildError, discordAccessResolver, discordGet } from "../../src/painel/access.js";
import { findPainelStore } from "../../src/painel/stores.js";
import { updateSettings } from "../../src/modules/settings/settings.service.js";
import { FakeDiscord } from "../fixtures/fake-discord.js";
import { hasDatabase, resetDatabase } from "./helpers.js";

describe.skipIf(!hasDatabase)("painel: acesso conferido no Discord", () => {
  let fake: FakeDiscord;

  beforeEach(async () => {
    await resetDatabase();
    fake = new FakeDiscord({ guildId: env.DISCORD_GUILD_ID, botId: env.DISCORD_CLIENT_ID });
    fake.createClient();
    await updateSettings({ supportRoleId: fake.staffRoleId }, "teste");
  });
  afterAll(async () => {
    await resetDatabase();
    await prisma.$disconnect();
  });

  const resolver = () => discordAccessResolver({ fetch: (url, init) => fake.request(url, init ?? {}) });

  it("dono e cargo com Administrador = admin; cargo de suporte = equipe; comprador e quem não está no servidor = nada", async () => {
    const store = findPainelStore("kernyx")!;
    const access = resolver();
    expect(await access.levelFor(fake.ownerId, store)).toBe("admin");
    expect(await access.levelFor(fake.staffId, store)).toBe("staff");
    expect(await access.levelFor(fake.customerId, store)).toBeNull();
    expect(await access.levelFor("399999999999999999", store)).toBeNull();
  });

  it("guarda por pouco tempo; com fresh confere de novo (quem perdeu o cargo perde o acesso na hora)", async () => {
    const store = findPainelStore("kernyx")!;
    const access = resolver();
    expect(await access.levelFor(fake.staffId, store)).toBe("staff");
    fake.members.get(fake.staffId)!.roles = [];
    expect(await access.levelFor(fake.staffId, store)).toBe("staff");
    expect(await access.levelFor(fake.staffId, store, { fresh: true })).toBeNull();
  });

  it("Discord fora do ar: avisa que não deu para conferir (não libera nem nega por engano)", async () => {
    const store = findPainelStore("kernyx")!;
    fake.failures.push({ path: /\/members\//, status: 500 });
    await expect(resolver().levelFor(fake.staffId, store)).rejects.toBeInstanceOf(AccessUnavailableError);
  });

  it("bot fora do servidor da loja (Unknown Guild / Missing Access): avisa isso, não \"você não é da equipe\"", async () => {
    const store = findPainelStore("kernyx")!;
    fake.failures.push({ path: /\/members\//, status: 404, code: 10004, times: 1 });
    await expect(resolver().levelFor(fake.staffId, store)).rejects.toBeInstanceOf(BotNotInGuildError);
    fake.failures.push({ path: /\/members\//, status: 403, code: 50001, times: 1 });
    await expect(resolver().levelFor(fake.staffId, store)).rejects.toBeInstanceOf(BotNotInGuildError);
    // Quem só não está no servidor (Unknown Member) continua sendo "nada", sem erro.
    expect(await resolver().levelFor("399999999999999999", store)).toBeNull();
  });

  it("429 do Discord: espera o que ele pediu e tenta uma vez de novo; espera longa demais vira \"tente em instantes\"", async () => {
    const store = findPainelStore("kernyx")!;
    fake.failures.push({ path: /\/members\//, status: 429, retryAfter: 0.05, times: 1 });
    expect(await resolver().levelFor(fake.staffId, store)).toBe("staff");
    fake.failures.push({ path: /\/members\//, status: 429, retryAfter: 60, times: 1 });
    await expect(resolver().levelFor(fake.staffId, store)).rejects.toBeInstanceOf(AccessUnavailableError);
  });

  it("no máximo 4 consultas ao Discord ao mesmo tempo (Minhas lojas com muitas lojas não estoura o limite)", async () => {
    let now = 0;
    let peak = 0;
    const slow = async () => {
      now += 1;
      peak = Math.max(peak, now);
      await new Promise((resolve) => setTimeout(resolve, 20));
      now -= 1;
      return new Response("{}", { status: 200, headers: { "content-type": "application/json" } });
    };
    await Promise.all(Array.from({ length: 12 }, (_, i) => discordGet(slow, "token-falso", `/guilds/1/members/${i}`)));
    expect(peak).toBe(4);
  });
});
