// Backup do banco feito na hora (/config backup), com o pg_dump de verdade no schema de teste.
// A cópia para o canal de backups vai para um Discord simulado (nada sai do computador).
import { existsSync, rmSync } from "node:fs";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { prisma } from "../../src/database/client.js";
import { backupDir, findPgDump, listBackups } from "../../src/lib/backup.js";
import { AuditType } from "../../src/modules/audit/audit.types.js";
import { hasDatabase, resetDatabase } from "./helpers.js";

const STAFF = "300000000000000000";
const canRun = hasDatabase && findPgDump() !== null;

describe.skipIf(!canRun)("backup do banco na hora (banco)", () => {
  const calls: string[] = [];
  let backupNow: typeof import("../../src/discord/db-backup.js").backupNow;

  beforeAll(async () => {
    rmSync(backupDir(), { recursive: true, force: true });
    await resetDatabase();
    // Discord simulado: precisa existir antes de o módulo do backup ser carregado.
    vi.stubGlobal("fetch", async (url: string) => {
      calls.push(String(url));
      return new Response(JSON.stringify({ id: "1" }), { status: 200 });
    });
    ({ backupNow } = await import("../../src/discord/db-backup.js"));
  });
  afterAll(async () => {
    vi.unstubAllGlobals();
    rmSync(backupDir(), { recursive: true, force: true });
    if (hasDatabase) await resetDatabase();
    await prisma.$disconnect();
  });

  it("faz o backup, manda a cópia, registra quem pediu e não deixa repetir em menos de 10 minutos", async () => {
    const result = await backupNow(STAFF);
    expect(result.size).toBeGreaterThan(0);
    expect(result.offsite).toBe("sent");
    expect(calls.some((u) => u.includes("/webhooks/"))).toBe(true);
    const [latest] = listBackups();
    expect(latest && existsSync(latest.path)).toBe(true);

    const log = await prisma.auditLog.findFirst({ where: { type: AuditType.BackupCreated } });
    expect(log?.actorId).toBe(STAFF);

    await expect(backupNow(STAFF)).rejects.toThrow(/Espere 10 minutos/);
    expect(listBackups()).toHaveLength(1);
  });
});
