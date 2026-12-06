// Verificação de membros: desafios de captcha, limite de tentativas,
// bloqueio de contas novas e proteção contra ataques (muitas entradas de uma vez).
import { generateCaptchaCode, normalizeCaptchaAnswer } from "./captcha.js";

const CAPTCHA_TTL_MS = 5 * 60_000;
const MAX_WRONG_ATTEMPTS = 3;
export const LOCKOUT_MS = 5 * 60_000;
/** Janela usada para detectar ataques: verificações por minuto. */
const RAID_WINDOW_MS = 60_000;
/** Quanto tempo a verificação fica trancada depois de um ataque detectado. */
export const RAID_LOCK_MINUTES = 10;

interface Challenge {
  code: string;
  expiresAt: number;
}

const challenges = new Map<string, Challenge>();
const wrongAttempts = new Map<string, number>();
const lockouts = new Map<string, number>();
let recentVerifications: number[] = [];

type ChallengeResult = { ok: true; code: string } | { ok: false; lockedUntil: number };

/** Cria um código novo para a pessoa (substitui o anterior). */
export function startChallenge(userId: string, now = Date.now()): ChallengeResult {
  const lockedUntil = lockouts.get(userId);
  if (lockedUntil && lockedUntil > now) return { ok: false, lockedUntil };
  if (lockedUntil) lockouts.delete(userId);
  const code = generateCaptchaCode();
  challenges.set(userId, { code, expiresAt: now + CAPTCHA_TTL_MS });
  return { ok: true, code };
}

type AnswerResult =
  | { status: "ok" }
  | { status: "wrong"; attemptsLeft: number }
  | { status: "expired" }
  | { status: "locked"; lockedUntil: number };

/** Confere a resposta. Depois de 3 erros, a pessoa espera 5 minutos. */
export function checkAnswer(userId: string, answer: string, now = Date.now()): AnswerResult {
  const lockedUntil = lockouts.get(userId);
  if (lockedUntil && lockedUntil > now) return { status: "locked", lockedUntil };

  const challenge = challenges.get(userId);
  if (!challenge || challenge.expiresAt <= now) {
    challenges.delete(userId);
    return { status: "expired" };
  }
  challenges.delete(userId); // cada código vale uma tentativa só

  if (normalizeCaptchaAnswer(answer) === challenge.code) {
    wrongAttempts.delete(userId);
    return { status: "ok" };
  }
  const wrong = (wrongAttempts.get(userId) ?? 0) + 1;
  if (wrong >= MAX_WRONG_ATTEMPTS) {
    wrongAttempts.delete(userId);
    const until = now + LOCKOUT_MS;
    lockouts.set(userId, until);
    return { status: "locked", lockedUntil: until };
  }
  wrongAttempts.set(userId, wrong);
  return { status: "wrong", attemptsLeft: MAX_WRONG_ATTEMPTS - wrong };
}

/**
 * Registra uma verificação concluída. Retorna true quando passou do limite
 * por minuto (sinal de ataque com contas falsas).
 */
export function recordVerification(limitPerMinute: number, now = Date.now()): boolean {
  recentVerifications = recentVerifications.filter((t) => now - t < RAID_WINDOW_MS);
  recentVerifications.push(now);
  return limitPerMinute > 0 && recentVerifications.length > limitPerMinute;
}

/** Idade da conta do Discord em dias. */
export function accountAgeDays(createdTimestamp: number, now = Date.now()): number {
  return Math.floor((now - createdTimestamp) / 86_400_000);
}

export function isLocked(lockedUntil: string | null, now = Date.now()): boolean {
  return lockedUntil !== null && new Date(lockedUntil).getTime() > now;
}

/** Trancamento manual: "até ser destrancado". */
export const MANUAL_LOCK_UNTIL = "9999-12-31T00:00:00.000Z";

/** Limpa o estado em memória (usado nos testes). */
export function resetVerificationState(): void {
  challenges.clear();
  wrongAttempts.clear();
  lockouts.clear();
  recentVerifications = [];
}

// Limpeza periódica para a memória não crescer.
setInterval(() => {
  const now = Date.now();
  for (const [user, challenge] of challenges) if (challenge.expiresAt <= now) challenges.delete(user);
  for (const [user, until] of lockouts) if (until <= now) lockouts.delete(user);
}, 60_000).unref();
