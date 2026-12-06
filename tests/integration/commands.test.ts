// Registro automático dos comandos: só manda ao Discord quando a lista mudou (ou quando o bot entra no servidor).
import type { REST } from "discord.js";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { prisma } from "../../src/database/client.js";
import { registerGuildCommands } from "../../src/discord/commands/register.js";
import { getSettings } from "../../src/modules/settings/settings.service.js";
import { hasDatabase, resetDatabase } from "./helpers.js";

function fakeRest() {
  const puts: { route: string; names: string[] }[] = [];
  const rest = {
    put: async (route: string, options: { body: { name: string }[] }) => {
      puts.push({ route, names: options.body.map((c) => c.name) });
      return options.body;
    },
  } as unknown as REST;
  return { rest, puts };
}

describe.skipIf(!hasDatabase)("registro dos comandos", () => {
  beforeEach(async () => {
    await resetDatabase();
  });
  afterAll(async () => {
    if (hasDatabase) await resetDatabase();
    await prisma.$disconnect();
  });

  it("registra na primeira vez, pula se nada mudou e força quando o bot entra no servidor", async () => {
    const { rest, puts } = fakeRest();
    const first = await registerGuildCommands(rest);
    expect(first.changed).toBe(true);
    expect(first.names).toContain("ajuda");
    expect(puts[0]!.route).toContain(`/guilds/${process.env.DISCORD_GUILD_ID}/commands`);

    expect((await registerGuildCommands(rest)).changed).toBe(false);
    expect(puts).toHaveLength(1);

    expect((await registerGuildCommands(rest, { force: true })).changed).toBe(true);
    expect(puts).toHaveLength(2);

    // A linha de controle não aparece como configuração da loja.
    expect(Object.keys(await getSettings()).some((key) => key.startsWith("commands:"))).toBe(false);
  });
});
