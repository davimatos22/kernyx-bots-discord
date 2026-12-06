// Histórico de moderação: avisos, castigos, expulsões, banimentos e o que a Nyx apagou sozinha.
import { type Db, prisma } from "../../database/client.js";
import type { ModAction, ModActionType } from "../../generated/prisma/client.js";

export type { ModAction, ModActionType };

const DAY_MS = 86_400_000;

export const MOD_ACTION_LABELS: Record<ModActionType, string> = {
  WARN: "⚠️ Aviso",
  TIMEOUT: "🔇 Castigo",
  UNTIMEOUT: "🔊 Castigo tirado",
  KICK: "👢 Expulsão",
  BAN: "🔨 Banimento",
  UNBAN: "🕊️ Desbanido",
  PURGE: "🧹 Mensagens apagadas",
  AUTOMOD: "🛡️ Moderação automática",
};

export async function recordModAction(input: {
  targetId: string;
  targetName: string;
  moderatorId: string;
  type: ModActionType;
  reason?: string | null;
  durationMinutes?: number | null;
}): Promise<ModAction> {
  return prisma.modAction.create({
    data: {
      targetId: input.targetId,
      targetName: input.targetName.slice(0, 100),
      moderatorId: input.moderatorId,
      type: input.type,
      reason: input.reason?.trim().slice(0, 500) || null,
      durationMinutes: input.durationMinutes ?? null,
    },
  });
}

/** Avisos recebidos nos últimos dias (para o castigo automático). */
export function countRecentWarnings(targetId: string, days = 30): Promise<number> {
  return prisma.modAction.count({
    where: { targetId, type: "WARN", createdAt: { gte: new Date(Date.now() - days * DAY_MS) } },
  });
}

export function listModActions(targetId: string, limit = 20): Promise<ModAction[]> {
  return prisma.modAction.findMany({ where: { targetId }, orderBy: { createdAt: "desc" }, take: limit });
}

/** As ações mais recentes do servidor (painel web). */
export function listRecentModActions(db: Db = prisma, take = 50): Promise<ModAction[]> {
  return db.modAction.findMany({ orderBy: { createdAt: "desc" }, take });
}

/** Quantidade de cada tipo, para o resumo do histórico. */
export async function summarizeModActions(targetId: string): Promise<Partial<Record<ModActionType, number>>> {
  const groups = await prisma.modAction.groupBy({ by: ["type"], where: { targetId }, _count: { _all: true } });
  return Object.fromEntries(groups.map((g) => [g.type, g._count._all]));
}
