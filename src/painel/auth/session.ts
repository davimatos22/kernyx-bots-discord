// Sessões do painel: o navegador guarda um valor aleatório num cookie HttpOnly; o banco (da central)
// guarda só o resumo SHA-256 dele. Vale 7 dias; "Sair" e "Sair de todos os aparelhos" encerram na hora.
import type { IncomingMessage } from "node:http";
import { prisma } from "../../database/client.js";
import type { DashboardSession } from "../../generated/prisma/client.js";
import { hmacTag, randomToken, safeEqual, sha256 } from "../../lib/crypto.js";

export const SESSION_COOKIE = "kx_sessao";
const SESSION_TTL_MS = 7 * 86_400_000;
/** Atualiza "visto por último" no máximo a cada 5 minutos (evita uma gravação por página). */
const TOUCH_EVERY_MS = 5 * 60_000;

export type PainelSession = DashboardSession;

export interface DiscordIdentity {
  id: string;
  username: string;
  avatar: string | null;
}

export async function createSession(user: DiscordIdentity, now = new Date()): Promise<{ token: string; session: PainelSession }> {
  const token = randomToken(32);
  const session = await prisma.dashboardSession.create({
    data: {
      tokenHash: sha256(token),
      discordUserId: user.id,
      username: user.username.slice(0, 100),
      avatar: user.avatar,
      expiresAt: new Date(now.getTime() + SESSION_TTL_MS),
    },
  });
  // Sessões vencidas há mais de um dia não servem para nada: limpa de vez em quando.
  await prisma.dashboardSession.deleteMany({ where: { expiresAt: { lt: new Date(now.getTime() - 86_400_000) } } }).catch(() => undefined);
  return { token, session };
}

/** A sessão do cookie, se ainda vale (não venceu nem foi encerrada). */
export async function findSession(token: string | null, now = new Date()): Promise<PainelSession | null> {
  if (!token || token.length > 100) return null;
  const session = await prisma.dashboardSession.findUnique({ where: { tokenHash: sha256(token) } });
  if (!session || session.revokedAt || session.expiresAt <= now) return null;
  if (now.getTime() - session.lastSeenAt.getTime() > TOUCH_EVERY_MS) {
    await prisma.dashboardSession.update({ where: { id: session.id }, data: { lastSeenAt: now } }).catch(() => undefined);
  }
  return session;
}

export async function revokeSession(sessionId: string, now = new Date()): Promise<void> {
  await prisma.dashboardSession.updateMany({ where: { id: sessionId, revokedAt: null }, data: { revokedAt: now } });
}

/** "Sair de todos os aparelhos": encerra todas as sessões da pessoa. */
export async function revokeAllSessions(discordUserId: string, now = new Date()): Promise<number> {
  const { count } = await prisma.dashboardSession.updateMany({ where: { discordUserId, revokedAt: null }, data: { revokedAt: now } });
  return count;
}

/** Token contra formulários falsos (CSRF): preso à sessão, sem precisar guardar nada. */
export function csrfToken(sessionId: string): string {
  return hmacTag(sessionId, "csrf");
}

export function verifyCsrf(sessionId: string, token: string | null | undefined): boolean {
  return typeof token === "string" && token.length > 0 && safeEqual(token, csrfToken(sessionId));
}

export function readCookie(req: IncomingMessage, name: string): string | null {
  const header = req.headers.cookie;
  if (!header) return null;
  for (const part of header.split(";")) {
    const index = part.indexOf("=");
    if (index < 0) continue;
    if (part.slice(0, index).trim() !== name) continue;
    // Cookie estragado (ex.: "%E0%A4%A") vale como "sem cookie", não como erro na página.
    try {
      return decodeURIComponent(part.slice(index + 1).trim());
    } catch {
      return null;
    }
  }
  return null;
}

export function sessionCookie(token: string, secure: boolean, maxAgeMs = SESSION_TTL_MS): string {
  return [
    `${SESSION_COOKIE}=${encodeURIComponent(token)}`,
    "Path=/",
    "HttpOnly",
    "SameSite=Lax",
    `Max-Age=${Math.floor(maxAgeMs / 1000)}`,
    secure ? "Secure" : null,
  ]
    .filter(Boolean)
    .join("; ");
}

export function clearedSessionCookie(secure: boolean): string {
  return sessionCookie("", secure, 0);
}
