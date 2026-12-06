// Sorteios: participantes, fim automático e escolha dos ganhadores.
import { randomInt } from "node:crypto";
import { type Db, prisma } from "../../database/client.js";
import type { Giveaway } from "../../generated/prisma/client.js";
import { BusinessRuleError, ValidationError } from "../../lib/errors.js";

export type { Giveaway };

/** "30m", "2h", "1d 12h", "90" (minutos) → minutos. null se não entender. */
export function parseDuration(raw: string): number | null {
  const text = raw.trim().toLowerCase().replace(/\s+/g, "");
  if (/^\d+$/.test(text)) return Number(text);
  const parts = [...text.matchAll(/(\d+)(dias?|d|horas?|h|minutos?|min|m)/g)];
  if (parts.length === 0 || parts.map((p) => p[0]).join("") !== text) return null;
  return parts.reduce((total, [, value, unit]) => {
    const n = Number(value);
    if (unit!.startsWith("d")) return total + n * 1440;
    if (unit!.startsWith("h")) return total + n * 60;
    return total + n;
  }, 0);
}

export async function createGiveaway(input: {
  channelId: string;
  prize: string;
  winnersCount: number;
  minutes: number;
  customersOnly: boolean;
  createdBy: string;
}): Promise<Giveaway> {
  if (input.minutes < 1 || input.minutes > 60 * 24 * 60) throw new ValidationError("O sorteio pode durar de 1 minuto a 60 dias.");
  if (input.winnersCount < 1 || input.winnersCount > 20) throw new ValidationError("De 1 a 20 ganhadores.");
  return prisma.giveaway.create({
    data: {
      channelId: input.channelId,
      prize: input.prize.trim().slice(0, 200),
      winnersCount: input.winnersCount,
      customersOnly: input.customersOnly,
      endsAt: new Date(Date.now() + input.minutes * 60_000),
      createdBy: input.createdBy,
    },
  });
}

export async function setGiveawayMessage(id: string, messageId: string): Promise<void> {
  await prisma.giveaway.update({ where: { id }, data: { messageId } });
}

export function getGiveaway(id: string): Promise<Giveaway | null> {
  return prisma.giveaway.findUnique({ where: { id } });
}

export function countEntries(giveawayId: string): Promise<number> {
  return prisma.giveawayEntry.count({ where: { giveawayId } });
}

/** Entra ou sai do sorteio. */
export async function toggleEntry(giveawayId: string, discordId: string): Promise<{ joined: boolean; entries: number }> {
  const giveaway = await getGiveaway(giveawayId);
  if (!giveaway) throw new BusinessRuleError("Esse sorteio não existe mais.");
  if (giveaway.endedAt || giveaway.endsAt <= new Date()) throw new BusinessRuleError("Esse sorteio já acabou.");
  if (giveaway.customersOnly) {
    const bought = await prisma.order.count({ where: { user: { discordId }, status: { in: ["PAID", "DELIVERED"] } } });
    if (bought === 0) throw new BusinessRuleError("Esse sorteio é só para quem já comprou na loja.");
  }
  const key = { giveawayId_discordId: { giveawayId, discordId } };
  const existing = await prisma.giveawayEntry.findUnique({ where: key });
  if (existing) await prisma.giveawayEntry.delete({ where: key });
  else await prisma.giveawayEntry.create({ data: { giveawayId, discordId } });
  return { joined: !existing, entries: await countEntries(giveawayId) };
}

/** Escolhe ganhadores ao acaso (sem repetir e sem os de fora da lista). */
async function drawWinners(giveawayId: string, count: number, exclude: string[] = []): Promise<string[]> {
  const entries = await prisma.giveawayEntry.findMany({ where: { giveawayId }, select: { discordId: true } });
  const pool = entries.map((e) => e.discordId).filter((id) => !exclude.includes(id));
  const winners: string[] = [];
  while (winners.length < count && pool.length > 0) winners.push(pool.splice(randomInt(pool.length), 1)[0]!);
  return winners;
}

/**
 * Encerra um sorteio (uma vez só): sorteia e guarda os ganhadores numa única gravação.
 * Se algo falhar antes, o sorteio continua aberto e a rotina tenta de novo (nunca fica
 * "encerrado sem ganhadores"). Dois encerramentos ao mesmo tempo: só um vale.
 */
export async function finishGiveaway(id: string): Promise<{ giveaway: Giveaway; winners: string[]; entries: number } | null> {
  const giveaway = await getGiveaway(id);
  if (!giveaway || giveaway.endedAt) return null;
  const winners = await drawWinners(id, giveaway.winnersCount);
  const { count } = await prisma.giveaway.updateMany({ where: { id, endedAt: null }, data: { endedAt: new Date(), winnerIds: winners } });
  if (count === 0) return null;
  return { giveaway: (await getGiveaway(id))!, winners, entries: await countEntries(id) };
}

/** Sorteia de novo (ex.: ganhador não respondeu), sem repetir quem já ganhou. */
export async function rerollGiveaway(id: string, count: number): Promise<{ giveaway: Giveaway; winners: string[] }> {
  const giveaway = await getGiveaway(id);
  if (!giveaway?.endedAt) throw new BusinessRuleError("Só dá pra sortear de novo depois que o sorteio acaba.");
  const winners = await drawWinners(id, count, giveaway.winnerIds);
  const updated = await prisma.giveaway.update({ where: { id }, data: { winnerIds: [...giveaway.winnerIds, ...winners] } });
  return { giveaway: updated, winners };
}

export function listDueGiveaways(now = new Date()): Promise<Giveaway[]> {
  return prisma.giveaway.findMany({ where: { endedAt: null, endsAt: { lte: now } }, take: 20 });
}

export function searchGiveaways(ended: boolean, query: string): Promise<Giveaway[]> {
  return prisma.giveaway.findMany({
    where: { endedAt: ended ? { not: null } : null, prize: { contains: query, mode: "insensitive" } },
    orderBy: { createdAt: "desc" },
    take: 25,
  });
}

/** Sorteios da loja (painel web): em andamento primeiro, depois os encerrados. */
export function listGiveaways(db: Db = prisma, take = 30) {
  return db.giveaway.findMany({
    orderBy: [{ endedAt: { sort: "desc", nulls: "first" } }, { endsAt: "desc" }],
    take,
    include: { _count: { select: { entries: true } } },
  });
}
