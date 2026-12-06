// Conversa dos tickets fechados, guardada para a equipe da loja consultar no painel web. É dado pessoal de
// quem comprou (LGPD): fica só 90 dias e é apagada sozinha (tarefa diária); só a equipe da loja vê.
import { type Db, prisma } from "../../database/client.js";
import { Prisma } from "../../generated/prisma/client.js";

export const TRANSCRIPT_KEEP_DAYS = 90;
/** Limite de tamanho (o histórico do Discord já vem limitado a algumas centenas de mensagens). */
const MAX_TRANSCRIPT_CHARS = 200_000;
const DAY_MS = 86_400_000;

/** Guarda (ou troca) a conversa de um ticket. */
export async function saveTicketTranscript(ticketId: string, content: string, messages: number, now = new Date(), db: Db = prisma): Promise<void> {
  const text = content.length > MAX_TRANSCRIPT_CHARS ? `${content.slice(0, MAX_TRANSCRIPT_CHARS)}\n[… cortado: conversa longa demais]` : content;
  const expiresAt = new Date(now.getTime() + TRANSCRIPT_KEEP_DAYS * DAY_MS);
  await db.ticketTranscript.upsert({
    where: { ticketId },
    create: { ticketId, content: text, messages, createdAt: now, expiresAt },
    update: { content: text, messages, createdAt: now, expiresAt },
  });
}

/** A conversa guardada (null = não guardada ou já apagada pelo prazo). */
export function getTicketTranscript(ticketId: string, db: Db = prisma, now = new Date()) {
  return db.ticketTranscript.findFirst({ where: { ticketId, expiresAt: { gt: now } } });
}

/** Apaga as conversas que passaram do prazo. Devolve quantas (banco ainda sem a tabela: nada a apagar). */
export async function purgeExpiredTranscripts(now = new Date(), db: Db = prisma): Promise<number> {
  try {
    const { count } = await db.ticketTranscript.deleteMany({ where: { expiresAt: { lte: now } } });
    return count;
  } catch (err) {
    if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2021") return 0;
    throw err;
  }
}
