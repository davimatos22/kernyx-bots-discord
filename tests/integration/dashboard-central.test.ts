// Fila do painel, central do Kernyx (lado do bot, Discord simulado): suspender e reativar uma loja de
// cliente gravam a licença na loja e avisam o dono; só admin da central suspende; a etapa da ativação
// muda e o cliente é avisado. Os comandos da central não rodam no bot de uma loja comum.
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

vi.hoisted(() => {
  process.env.MODULES = "loja";
});

import { env } from "../../src/config/env.js";
import { prisma } from "../../src/database/client.js";
import { runDashboardCommand } from "../../src/discord/dashboard-commands.js";
import type { PrismaClient } from "../../src/generated/prisma/client.js";
import { logger } from "../../src/lib/logger.js";
import type { CommandType } from "../../src/modules/dashboard-commands/command-types.js";
import { enqueueCommand } from "../../src/modules/dashboard-commands/command.service.js";
import { clearSettingsCache, updateSettings } from "../../src/modules/settings/settings.service.js";
import { closeTenantDbs } from "../../src/modules/tenants/tenant-registry.js";
import { FakeDiscord } from "../fixtures/fake-discord.js";
import { hasDatabase, resetDatabase } from "./helpers.js";
import { prepareClientStore } from "./painel-helpers.js";

describe.skipIf(!hasDatabase)("fila do painel: central do Kernyx no bot", () => {
  let fake: FakeDiscord;
  let lojab: PrismaClient;
  let seq = 0;

  beforeAll(async () => {
    vi.spyOn(logger, "warn").mockImplementation((() => undefined) as never);
    // O dono da loja B é o "cliente" do Discord simulado (recebe o aviso no privado).
    ({ db: lojab } = await prepareClientStore("lojab", { dono: "300000000000000003" }));
  }, 120_000);
  beforeEach(async () => {
    await resetDatabase();
    await resetDatabase(lojab);
    clearSettingsCache();
    fake = new FakeDiscord({ guildId: env.DISCORD_GUILD_ID, botId: env.DISCORD_CLIENT_ID });
    fake.createClient();
    await updateSettings({ supportRoleId: fake.staffRoleId, adminRoleId: fake.adminRoleId, logChannelId: fake.channelByName("equipe")!.id as string }, "teste");
  });
  afterAll(async () => {
    vi.restoreAllMocks();
    await closeTenantDbs();
    await resetDatabase(lojab);
    await lojab.$disconnect();
    await resetDatabase();
    await prisma.$disconnect();
  });

  async function run(type: CommandType, payload: Record<string, unknown>, by = fake.ownerId) {
    seq += 1;
    const { command } = await enqueueCommand({ type, payload: payload as never, requestedBy: by, requestKey: `central-${seq}` });
    await runDashboardCommand(fake.client, command.id);
    return prisma.dashboardCommand.findUniqueOrThrow({ where: { id: command.id } });
  }

  const dmsTo = (discordId: string) => [...fake.messages.values()].filter((m) => (m as { dmOf?: string }).dmOf === discordId);

  it("suspender grava a licença suspensa na loja e avisa o dono; reativar desfaz", async () => {
    expect(fake.customerId).toBe("300000000000000003");
    const done = await run("tenant.suspend", { tenantId: "lojab", reason: "Venda de contas roubadas" });
    expect(done.status).toBe("DONE");
    expect(done.message).toMatch(/Loja suspensa/);
    const licenses = (await lojab.setting.findUniqueOrThrow({ where: { key: "licenses" } })).value as { suspended?: { reason: string } };
    expect(licenses.suspended?.reason).toBe("Venda de contas roubadas");
    expect(JSON.stringify(dmsTo(fake.customerId))).toContain("Venda de contas roubadas");

    // Suspender de novo: recusado com a mensagem do Discord.
    expect((await run("tenant.suspend", { tenantId: "lojab", reason: "De novo, outra vez" })).message).toMatch(/já está suspensa/);

    expect((await run("tenant.reinstate", { tenantId: "lojab" })).status).toBe("DONE");
    const after = (await lojab.setting.findUniqueOrThrow({ where: { key: "licenses" } })).value as { suspended?: unknown };
    expect(after.suspended).toBeUndefined();
  });

  it("só admin da central suspende: a equipe é recusada", async () => {
    const done = await run("tenant.suspend", { tenantId: "lojab", reason: "Tentativa da equipe" }, fake.staffId);
    expect(done.status).toBe("FAILED");
    expect(done.message).toMatch(/Só administradores/);
    expect(await prisma.setting.count({ where: { key: "suspension:lojab" } })).toBe(0);
  });

  it("a etapa da ativação muda e o cliente é avisado; a observação fica salva", async () => {
    const user = await prisma.user.create({ data: { discordId: fake.customerId, username: "cliente" } });
    const paidAt = new Date();
    const order = await prisma.order.create({
      data: { code: "PED-ATIV1", userId: user.id, customerName: "cliente", status: "DELIVERED", subtotalCents: 2990, totalCents: 2990, expiresAt: paidAt, paidAt },
    });
    await prisma.planActivation.create({ data: { orderId: order.id, startsAt: paidAt, dueAt: new Date(paidAt.getTime() + 72 * 3_600_000) } });
    const stage = await run("activation.stage", { orderId: order.id, stage: "IN_PROGRESS" }, fake.staffId);
    expect(stage.status).toBe("DONE");
    expect((await prisma.planActivation.findUniqueOrThrow({ where: { orderId: order.id } })).status).toBe("IN_PROGRESS");
    expect(dmsTo(fake.customerId).length).toBeGreaterThan(0);
    expect((await run("activation.note", { orderId: order.id, note: "Esperando o ID do servidor" }, fake.staffId)).status).toBe("DONE");
    expect((await prisma.planActivation.findUniqueOrThrow({ where: { orderId: order.id } })).note).toBe("Esperando o ID do servidor");
  });
});
