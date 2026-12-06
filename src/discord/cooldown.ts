// Proteção simples contra cliques repetidos/spam (em memória).
const lastHit = new Map<string, number>();

/** Retorna quantos ms faltam se ainda estiver em espera; 0 se pode prosseguir. */
export function hitCooldown(userId: string, bucket: string, ms: number): number {
  const key = `${bucket}:${userId}`;
  const now = Date.now();
  const last = lastHit.get(key) ?? 0;
  if (now - last < ms) return ms - (now - last);
  lastHit.set(key, now);
  return 0;
}

// Limpeza periódica para a memória não crescer sem limite.
setInterval(() => {
  const cutoff = Date.now() - 60_000;
  for (const [key, time] of lastHit) if (time < cutoff) lastHit.delete(key);
}, 60_000).unref();
