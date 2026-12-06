// Ajudantes HTTP comuns ao site do Kernyx (src/web) e ao painel (src/painel): IP real atrás do proxy,
// leitura do corpo com limite e limite de requisições por chave.
import type { IncomingMessage } from "node:http";

/** Corpo maior que o limite (o chamador responde 413). */
export class BodyTooLargeError extends Error {
  constructor() {
    super("body too large");
  }
}

export async function readBody(req: IncomingMessage, maxBytes: number): Promise<string> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req) {
    size += (chunk as Buffer).length;
    if (size > maxBytes) throw new BodyTooLargeError();
    chunks.push(chunk as Buffer);
  }
  return Buffer.concat(chunks).toString("utf8");
}

export function clientIp(req: IncomingMessage): string {
  // Atrás do proxy, o IP real vem no x-forwarded-for (o proxy da hospedagem sobrescreve esse cabeçalho).
  const forwarded = req.headers["x-forwarded-for"];
  const first = (Array.isArray(forwarded) ? forwarded[0] : forwarded)?.split(",")[0]?.trim();
  return first || req.socket.remoteAddress || "?";
}

/** Limite simples de requisições por chave (IP, rota, sessão): protege contra abuso e tentativa e erro. */
export class RateLimiter {
  private readonly hits = new Map<string, number[]>();
  constructor(
    private readonly limit: number,
    private readonly windowMs = 60_000,
  ) {}
  allow(key: string, now = Date.now()): boolean {
    const list = (this.hits.get(key) ?? []).filter((t) => now - t < this.windowMs);
    list.push(now);
    this.hits.set(key, list);
    if (this.hits.size > 10_000) this.hits.clear();
    return list.length <= this.limit;
  }
}
