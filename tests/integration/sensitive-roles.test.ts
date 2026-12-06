// Cargos que dão poder ou pulam a verificação não podem ser vendidos nem dados por botão:
// o cargo de suporte confirma pagamentos e reembolsa; o de verificado pula o captcha.
import { PermissionFlagsBits, PermissionsBitField } from "discord.js";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { env } from "../../src/config/env.js";
import { prisma } from "../../src/database/client.js";
import { reservedRoleProblem, sellableRoleProblem } from "../../src/discord/role-grants.js";
import { clearSettingsCache, updateSettings } from "../../src/modules/settings/settings.service.js";
import { FakeDiscord } from "../fixtures/fake-discord.js";
import { hasDatabase, resetDatabase } from "./helpers.js";

describe.skipIf(!hasDatabase)("cargos sensíveis", () => {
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

  it("cargos da equipe e o de verificado ficam reservados", async () => {
    const verified = fake.planRoleId;
    await updateSettings({ supportRoleId: fake.staffRoleId, adminRoleId: fake.adminRoleId, verifiedRoleId: verified }, "teste");
    expect(await reservedRoleProblem(fake.staffRoleId)).toMatch(/equipe/);
    expect(await reservedRoleProblem(fake.adminRoleId)).toMatch(/equipe/);
    expect(await reservedRoleProblem(verified)).toMatch(/verifica/);
    expect(await reservedRoleProblem(fake.memberRoleId)).toBeNull();
  });

  it("permissões de moderação de voz, apelidos, eventos e tópicos também impedem a venda", () => {
    for (const permission of [
      PermissionFlagsBits.ManageNicknames,
      PermissionFlagsBits.ManageGuildExpressions,
      PermissionFlagsBits.ManageEvents,
      PermissionFlagsBits.ManageThreads,
      PermissionFlagsBits.MuteMembers,
      PermissionFlagsBits.MoveMembers,
    ]) {
      const role = fake.guild.roles.cache.get(fake.memberRoleId)!;
      (role as unknown as { permissions: PermissionsBitField }).permissions = new PermissionsBitField(permission);
      expect(sellableRoleProblem(fake.guild, role), String(permission)).toMatch(/moderação|administração/);
    }
  });

  it("um cargo comum continua podendo ser vendido", () => {
    const role = fake.guild.roles.cache.get(fake.memberRoleId)!;
    expect(sellableRoleProblem(fake.guild, role)).toBeNull();
  });
});
