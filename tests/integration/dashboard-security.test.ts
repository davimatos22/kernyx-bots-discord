// Fila do painel, segurança (lado da Nyx, Discord simulado): registro do servidor só em canal privado,
// ligar a proteção contra nuke faz a primeira cópia do servidor, moderação automática salva; e só admin.
import { PermissionFlagsBits } from "discord.js";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

vi.hoisted(() => {
  process.env.MODULES = "seguranca";
});

import { env } from "../../src/config/env.js";
import { prisma } from "../../src/database/client.js";
import { runDashboardCommand } from "../../src/discord/dashboard-commands.js";
import { logger } from "../../src/lib/logger.js";
import { enqueueCommand } from "../../src/modules/dashboard-commands/command.service.js";
import { clearSettingsCache, getSettings, updateSettings } from "../../src/modules/settings/settings.service.js";
import { FakeDiscord } from "../fixtures/fake-discord.js";
import { hasDatabase, resetDatabase } from "./helpers.js";

describe.skipIf(!hasDatabase)("fila do painel: segurança na Nyx", () => {
  let fake: FakeDiscord;
  let seq = 0;
  let privateId: string;

  beforeAll(() => {
    vi.spyOn(logger, "warn").mockImplementation((() => undefined) as never);
  });
  beforeEach(async () => {
    await resetDatabase();
    clearSettingsCache();
    fake = new FakeDiscord({ guildId: env.DISCORD_GUILD_ID, botId: env.DISCORD_CLIENT_ID });
    privateId = fake.addChannel({
      name: "registro",
      permission_overwrites: [{ id: env.DISCORD_GUILD_ID, type: 0, allow: "0", deny: String(PermissionFlagsBits.ViewChannel) }],
    }).id as string;
    fake.createClient();
    await updateSettings({ supportRoleId: fake.staffRoleId, adminRoleId: fake.adminRoleId }, "teste");
  });
  afterAll(async () => {
    vi.restoreAllMocks();
    await resetDatabase();
    await prisma.$disconnect();
  });

  async function run(payload: Record<string, unknown>, by = fake.ownerId) {
    seq += 1;
    const { command } = await enqueueCommand({ type: "security.settings", payload: payload as never, requestedBy: by, requestKey: `seg-${seq}` });
    await runDashboardCommand(fake.client, command.id);
    return prisma.dashboardCommand.findUniqueOrThrow({ where: { id: command.id } });
  }

  it("registro do servidor só num canal que a equipe vê; o público é recusado", async () => {
    const geral = fake.channelByName("geral")!.id as string;
    expect((await run({ serverLogChannelId: geral })).message).toMatch(/visível para todos/);
    expect((await run({ serverLogChannelId: privateId })).status).toBe("DONE");
    expect((await getSettings()).serverLogChannelId).toBe(privateId);
  });

  it("ligar a proteção contra nuke faz a primeira cópia; moderação automática salva", async () => {
    const done = await run({ antinukeEnabled: true, antinukeLimit: 4, automodEnabled: true, automodLinks: "all", modWarnLimit: 2 });
    expect(done.status).toBe("DONE");
    expect(done.message).toMatch(/primeira cópia/);
    expect(await prisma.serverBackup.count()).toBe(1);
    expect(await getSettings()).toMatchObject({ antinukeEnabled: true, antinukeLimit: 4, automodEnabled: true, automodLinks: "all", modWarnLimit: 2 });
  });

  it("só admin muda a segurança", async () => {
    const done = await run({ automodEnabled: true }, fake.staffId);
    expect(done.status).toBe("FAILED");
    expect((await getSettings()).automodEnabled).toBe(false);
  });
});
