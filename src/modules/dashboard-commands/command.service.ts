// Fila de comandos do painel (tabela dashboard_commands no banco de cada loja).
//  - o painel grava (enqueueCommand) e avisa os bots pelo PostgreSQL (pg_notify "kernyx_dashboard");
//  - o bot da loja reserva (claimCommand: só um executa), executa e conclui (finishCommand);
//  - vencidos não rodam (15 min) e um comando que travou no meio nunca é repetido sozinho.
import { type Db, isUniqueConstraintError, prisma } from "../../database/client.js";
import type { DashboardCommand, Prisma } from "../../generated/prisma/client.js";
import { BusinessRuleError } from "../../lib/errors.js";
import { type CommandType, SECRET_COMMAND_TYPES } from "./command-types.js";

export const DASHBOARD_NOTICE_CHANNEL = "kernyx_dashboard";
const COMMAND_TTL_MS = 15 * 60_000;
/** RUNNING há mais que isso: o bot caiu no meio. */
const COMMAND_STUCK_MS = 5 * 60_000;
/** Marca de "travou no meio" (não é código de erro para mostrar). */
const STUCK_MARK = "TRAVOU";

export type { DashboardCommand };

/**
 * Grava um comando. A mesma `requestKey` (clique duplo, F5) devolve o comando que já existe, sem criar
 * outro — desde que seja da mesma pessoa e do mesmo tipo.
 */
export async function enqueueCommand(
  input: { type: CommandType; payload: Prisma.InputJsonValue; requestedBy: string; requestKey: string },
  db: Db = prisma,
  now = new Date(),
): Promise<{ command: DashboardCommand; created: boolean }> {
  try {
    const command = await db.dashboardCommand.create({
      data: { ...input, expiresAt: new Date(now.getTime() + COMMAND_TTL_MS) },
    });
    return { command, created: true };
  } catch (err) {
    if (!isUniqueConstraintError(err)) throw err;
    const existing = await db.dashboardCommand.findUnique({ where: { requestKey: input.requestKey } });
    if (!existing || existing.requestedBy !== input.requestedBy || existing.type !== input.type) {
      throw new BusinessRuleError("Este formulário já foi usado. Recarregue a página e tente de novo.");
    }
    return { command: existing, created: false };
  }
}

/** Schema de um endereço de banco (cada loja tem o seu; sem "?schema=" é o public). */
export function schemaOfUrl(url: string): string {
  try {
    return new URL(url).searchParams.get("schema") || "public";
  } catch {
    return "public";
  }
}

/**
 * Avisa os bots que há comando novo. O aviso do PostgreSQL vale para o banco inteiro: vai com a loja e o
 * schema, e cada bot só pega os do próprio (assim um teste num schema à parte não acorda o bot de verdade).
 */
export async function notifyCommand(tenantId: string, commandId: string, schema: string, db: Db = prisma): Promise<void> {
  await db.$executeRaw`SELECT pg_notify(${DASHBOARD_NOTICE_CHANNEL}, ${JSON.stringify({ tenant: tenantId, id: commandId, schema })})`;
}

/** Reserva o comando para executar. false = outro já pegou, venceu ou não existe. */
export async function claimCommand(id: string, db: Db = prisma, now = new Date()): Promise<boolean> {
  const { count } = await db.dashboardCommand.updateMany({
    where: { id, status: "PENDING", expiresAt: { gt: now } },
    data: { status: "RUNNING", startedAt: now },
  });
  return count === 1;
}

export async function finishCommand(
  id: string,
  outcome: {
    status: "DONE" | "FAILED";
    message: string;
    errorCode?: string | null;
    result?: Prisma.InputJsonValue | null;
    /** Dados que ficam guardados no lugar dos originais (conteúdo sensível apagado). */
    payload?: Prisma.InputJsonValue | null;
  },
  db: Db = prisma,
  now = new Date(),
): Promise<void> {
  // Se a limpeza achou que travou (passou de 5 min) e a ação terminou depois, vale o resultado de verdade.
  await db.dashboardCommand.updateMany({
    where: { id, OR: [{ status: "RUNNING" }, { status: "FAILED", errorCode: STUCK_MARK }] },
    data: {
      status: outcome.status,
      message: outcome.message.slice(0, 500),
      errorCode: outcome.errorCode ?? null,
      ...(outcome.result ? { result: outcome.result } : {}),
      ...(outcome.payload ? { payload: outcome.payload } : {}),
      finishedAt: now,
    },
  });
}

/**
 * Limpeza: PENDING vencido → EXPIRED ("o bot estava desligado; nada foi feito"); RUNNING travado → FAILED
 * ("confira antes de tentar de novo") — nunca repete sozinho uma ação que pode ter acontecido pela metade.
 */
export async function expireCommands(db: Db = prisma, now = new Date()): Promise<{ expired: number; stuck: number }> {
  // Conteúdo sensível (chaves, arquivos, PIX) não fica na fila: some dos que venceram ou travaram.
  await db.dashboardCommand.updateMany({
    where: {
      type: { in: SECRET_COMMAND_TYPES },
      OR: [
        { status: "PENDING", expiresAt: { lte: now } },
        { status: "RUNNING", startedAt: { lte: new Date(now.getTime() - COMMAND_STUCK_MS) } },
      ],
    },
    data: { payload: { removido: true } },
  });
  const expired = await db.dashboardCommand.updateMany({
    where: { status: "PENDING", expiresAt: { lte: now } },
    data: { status: "EXPIRED", message: "O bot da loja estava desligado e a ação venceu sem ser feita. Nada mudou: tente de novo.", finishedAt: now },
  });
  const stuck = await db.dashboardCommand.updateMany({
    where: { status: "RUNNING", startedAt: { lte: new Date(now.getTime() - COMMAND_STUCK_MS) } },
    data: {
      status: "FAILED",
      errorCode: STUCK_MARK,
      message: "O bot parou no meio desta ação. Confira o pedido (ou o item) antes de tentar de novo.",
      finishedAt: now,
    },
  });
  return { expired: expired.count, stuck: stuck.count };
}

/** Comandos esperando (rede de segurança quando o aviso do PostgreSQL se perde). */
export async function listPendingCommandIds(db: Db = prisma, now = new Date(), take = 20, types?: string[]): Promise<string[]> {
  const rows = await db.dashboardCommand.findMany({
    // Kex e Nyx dividem o banco: cada um só procura os tipos que executa (um não tampa a fila do outro).
    where: { status: "PENDING", expiresAt: { gt: now }, ...(types ? { type: { in: types } } : {}) },
    orderBy: { createdAt: "asc" },
    select: { id: true },
    take,
  });
  return rows.map((r) => r.id);
}

export function getCommand(id: string, db: Db = prisma): Promise<DashboardCommand | null> {
  return db.dashboardCommand.findUnique({ where: { id } });
}
