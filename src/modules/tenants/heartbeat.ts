// Sinal de vida dos bots: cada bot grava no próprio banco, a cada minuto, que está ligado.
// A central do Kernyx lê o sinal de cada cliente e avisa quando um bot para de responder.
import { prisma, type Db } from "../../database/client.js";

const HEARTBEAT_PREFIX = "heartbeat:";
/** Sem sinal há mais que isso, o bot é considerado fora do ar. */
const HEARTBEAT_STALE_MS = 5 * 60_000;

export interface Heartbeat {
  appId: string;
  product: "kex" | "nyx";
  at: Date;
}

/** Grava o sinal de vida deste bot (não mexe no cache das configurações). */
export async function beat(appId: string, product: "kex" | "nyx", now = new Date(), db: Db = prisma): Promise<void> {
  const key = `${HEARTBEAT_PREFIX}${appId}`;
  const value = { product, at: now.toISOString() };
  await db.setting.upsert({ where: { key }, create: { key, value, updatedBy: "system" }, update: { value, updatedBy: "system" } });
}

export async function readHeartbeats(db: Db = prisma): Promise<Heartbeat[]> {
  const rows = await db.setting.findMany({ where: { key: { startsWith: HEARTBEAT_PREFIX } } });
  return rows.flatMap((row) => {
    const value = row.value as { product?: unknown; at?: unknown } | null;
    const at = typeof value?.at === "string" ? new Date(value.at) : null;
    if (!at || Number.isNaN(at.getTime()) || (value?.product !== "kex" && value?.product !== "nyx")) return [];
    return [{ appId: row.key.slice(HEARTBEAT_PREFIX.length), product: value.product, at }];
  });
}

/**
 * O sinal mais recente de cada bot (Kex, Nyx). Quando o aplicativo do bot é trocado, o registro do
 * aplicativo antigo fica parado para sempre; ele não pode fazer o bot parecer fora do ar.
 */
export function latestPerProduct(heartbeats: Heartbeat[]): Heartbeat[] {
  const latest = new Map<Heartbeat["product"], Heartbeat>();
  for (const heartbeat of heartbeats) {
    const current = latest.get(heartbeat.product);
    if (!current || heartbeat.at > current.at) latest.set(heartbeat.product, heartbeat);
  }
  return [...latest.values()];
}

export function isStale(heartbeat: Heartbeat, now = new Date()): boolean {
  return now.getTime() - heartbeat.at.getTime() > HEARTBEAT_STALE_MS;
}
