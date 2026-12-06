// Registro central de eventos: grava no banco, no log do terminal e
// envia para "destinos" extras (ex.: canal de logs do Discord).
// Uma falha no registro NUNCA interrompe a operação principal.
import { type Db, prisma } from "../../database/client.js";
import type { Prisma } from "../../generated/prisma/client.js";
import { logger } from "../../lib/logger.js";
import { sanitizeForLog } from "../../lib/sanitize.js";
import type { AuditEvent, RecordedAuditEvent } from "./audit.types.js";

export type AuditSink = (event: RecordedAuditEvent) => Promise<void>;

const sinks: AuditSink[] = [];

export function registerAuditSink(sink: AuditSink): void {
  sinks.push(sink);
}

export async function audit(event: AuditEvent): Promise<void> {
  const data = event.data ? (sanitizeForLog(event.data) as Record<string, unknown>) : undefined;
  try {
    const row = await prisma.auditLog.create({
      data: {
        type: event.type,
        actorId: event.actorId ?? null,
        targetType: event.targetType ?? null,
        targetId: event.targetId ?? null,
        data: { summary: event.summary, ...(data ?? {}) } as Prisma.InputJsonValue,
      },
    });
    logger.info({ type: event.type, targetId: event.targetId, actorId: event.actorId }, event.summary);

    const recorded: RecordedAuditEvent = { ...event, ...(data ? { data } : {}), id: row.id, createdAt: row.createdAt };
    for (const sink of sinks) {
      sink(recorded).catch((err: unknown) => logger.warn({ err }, "Falha ao enviar log para um destino externo."));
    }
  } catch (err) {
    logger.error({ err, type: event.type }, "Falha ao registrar evento de auditoria.");
  }
}

export const AUDIT_PAGE_SIZE = 50;

/** Registro da loja com filtros (painel web), do mais novo para o mais antigo. */
export async function listAuditLogs(
  filters: { type?: string; actorId?: string; targetType?: string; targetId?: string },
  page = 1,
  db: Db = prisma,
) {
  const rows = await db.auditLog.findMany({
    where: {
      ...(filters.type ? { type: filters.type } : {}),
      ...(filters.actorId ? { actorId: filters.actorId } : {}),
      ...(filters.targetType ? { targetType: filters.targetType } : {}),
      ...(filters.targetId ? { targetId: filters.targetId } : {}),
    },
    orderBy: { createdAt: "desc" },
    skip: (Math.max(1, page) - 1) * AUDIT_PAGE_SIZE,
    take: AUDIT_PAGE_SIZE + 1,
  });
  return { logs: rows.slice(0, AUDIT_PAGE_SIZE), hasNext: rows.length > AUDIT_PAGE_SIZE };
}
