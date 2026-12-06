// Backup do banco: o automático (um por dia) e o feito na hora pelo /config backup.
// Os dois usam o mesmo caminho: pg_dump na hospedagem e a cópia criptografada no canal de backups.
import { isCentral } from "../config/env.js";
import { BusinessRuleError } from "../lib/errors.js";
import { listBackups, offsiteSender, runDatabaseBackup } from "../lib/backup.js";
import { logger } from "../lib/logger.js";
import { audit } from "../modules/audit/audit.service.js";
import { AuditType } from "../modules/audit/audit.types.js";

const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;
/** Intervalo mínimo entre um backup feito na hora e o anterior (evita encher o disco de cópias iguais). */
export const MANUAL_BACKUP_COOLDOWN_MS = 10 * MINUTE;

/** Avisos da cópia fora do servidor no canal de logs (a equipe percebe antes de precisar do backup). */
const OFFSITE_SUMMARY = {
  failed: (reason: string) =>
    `O backup foi salvo no servidor, mas a cópia criptografada não chegou ao canal de backups (${reason}). ` +
    "Se o webhook do canal foi apagado, crie outro e troque o BACKUP_WEBHOOK_URL no .env. O bot tenta de novo a cada hora.",
  too_big: "O backup do banco passou de 10 MB e não coube no canal de backups. Ele ficou só no servidor: guarde uma cópia à mão.",
  restored: "A cópia criptografada do backup voltou a chegar ao canal de backups.",
};

const offsite = offsiteSender(async (notice) => {
  if (notice.kind === "restored") logger.info("☁️ A cópia do backup voltou a chegar ao canal de backups.");
  else logger.warn(notice.kind === "failed" ? `A cópia do backup não chegou ao canal de backups: ${notice.reason}` : OFFSITE_SUMMARY.too_big);
  // O canal de backups é do Kernyx: só a central avisa no canal de logs (a loja do cliente não teria o que fazer).
  // Como todos usam o mesmo webhook, a falha dele aparece também no backup da central.
  if (!isCentral()) return;
  await audit({
    type: notice.kind === "restored" ? AuditType.BackupOffsiteRestored : AuditType.BackupOffsiteFailed,
    actorId: "system",
    targetType: "backup",
    targetId: "offsite",
    summary: notice.kind === "failed" ? OFFSITE_SUMMARY.failed(notice.reason) : OFFSITE_SUMMARY[notice.kind],
  });
});

/** Um backup por vez (o automático e o feito na hora nunca rodam juntos). */
let running: Promise<unknown> | null = null;
async function exclusive<T>(task: () => Promise<T>): Promise<T> {
  while (running) await running.catch(() => undefined);
  const current = task();
  running = current;
  try {
    return await current;
  } finally {
    if (running === current) running = null;
  }
}

/** Tarefa de hora em hora: faz o backup do dia, se ainda não saiu, e tenta de novo a cópia que falhou. */
export async function backupIfDue(): Promise<void> {
  await exclusive(async () => {
    const last = listBackups()[0];
    if (last && Date.now() - last.createdAt.getTime() < DAY) {
      await offsite.retry();
      return;
    }
    let path: string;
    try {
      const result = await runDatabaseBackup();
      path = result.path;
      logger.info(`💾 Backup do banco salvo em ${result.path} (${Math.round(result.size / 1024)} KB).`);
    } catch (err) {
      logger.error({ err }, "Falha no backup automático do banco.");
      await audit({
        type: AuditType.Error,
        actorId: "system",
        targetType: "backup",
        targetId: "daily",
        summary: `Falha no backup automático do banco: ${err instanceof Error ? err.message : String(err)}`,
      });
      return;
    }
    if ((await offsite.send(path)) === "sent") logger.info("☁️ Cópia criptografada do backup guardada no Discord.");
  });
}

export interface ManualBackupResult {
  size: number;
  /** Cópias antigas apagadas para manter só as mais recentes. */
  removed: number;
  /** Cópia criptografada no canal de backups: enviada, sem canal configurado, grande demais ou falhou. */
  offsite: "sent" | "skipped" | "too_big" | "failed";
}

/** Backup na hora (/config backup). Recusa se o último saiu há menos de 10 minutos. */
export async function backupNow(actorId: string, now = Date.now()): Promise<ManualBackupResult> {
  const last = listBackups()[0];
  if (last && now - last.createdAt.getTime() < MANUAL_BACKUP_COOLDOWN_MS) {
    const minutes = Math.max(1, Math.round((now - last.createdAt.getTime()) / MINUTE));
    throw new BusinessRuleError(
      `O último backup foi feito há ${minutes} min. Espere ${Math.round(MANUAL_BACKUP_COOLDOWN_MS / MINUTE)} minutos entre um e outro.`,
    );
  }
  return exclusive(async () => {
    let result: Awaited<ReturnType<typeof runDatabaseBackup>>;
    try {
      result = await runDatabaseBackup();
    } catch (err) {
      logger.error({ err }, "Falha no backup feito na hora.");
      // O detalhe (host e usuário do banco, mensagem do pg_dump) fica só no log do bot.
      const message = err instanceof Error ? err.message : "";
      throw new BusinessRuleError(
        message.startsWith("pg_dump não encontrado")
          ? `Não consegui fazer o backup: ${message}`
          : /server version mismatch/i.test(message)
            ? "Não consegui fazer o backup: o pg_dump instalado é mais antigo que o banco de dados. Instale o pg_dump da mesma versão do PostgreSQL (guia de implantação, parte dos backups)."
            : "Não consegui fazer o backup agora. O motivo ficou registrado no log do bot; tente de novo em alguns minutos ou fale com o suporte.",
      );
    }
    const sent = await offsite.send(result.path);
    const where = { sent: "cópia criptografada guardada no canal de backups", skipped: "sem canal de backups configurado", too_big: "grande demais para o canal de backups", failed: "a cópia não chegou ao canal de backups" }[sent];
    await audit({
      type: AuditType.BackupCreated,
      actorId,
      targetType: "backup",
      targetId: "manual",
      summary: `Backup do banco feito na hora (${Math.max(1, Math.round(result.size / 1024))} KB): ${where}.`,
    });
    return { size: result.size, removed: result.removed, offsite: sent };
  });
}
