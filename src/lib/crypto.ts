// Segredos guardados no banco (acessos do Mercado Pago), backups e links assinados.
//  - encryptSecret/decryptSecret: AES-256-GCM. Sem a SECRET_KEY, o que está no banco não serve para nada,
//    e qualquer alteração no texto guardado é detectada (a leitura falha).
//  - signToken/verifyToken: um texto com prazo de validade, assinado com HMAC-SHA256. Serve para o
//    botão "Conectar Mercado Pago" levar ao site sem ninguém conseguir trocar a loja ou o usuário do link.
import { createCipheriv, createDecipheriv, createHash, createHmac, hkdfSync, randomBytes, timingSafeEqual } from "node:crypto";
import { env } from "../config/env.js";

const VERSION = "v1";

/** Erro de segredo ausente, alterado ou com a chave errada. Nunca inclui o segredo. */
export class SecretError extends Error {}

function masterKey(key?: Buffer): Buffer {
  const value = key ?? (env.SECRET_KEY ? Buffer.from(env.SECRET_KEY, "base64") : null);
  if (value?.length !== 32) throw new SecretError("SECRET_KEY não configurada (32 bytes em base64).");
  return value;
}

/** Uma chave diferente para cada uso, derivada da principal (a mesma chave nunca cifra e assina). */
function derived(purpose: "encrypt" | "sign" | "backup" | "csrf", key?: Buffer): Buffer {
  return Buffer.from(hkdfSync("sha256", masterKey(key), Buffer.alloc(0), `kernyx:${purpose}`, 32));
}

/** Cifra um segredo. O resultado ("v1:...") é seguro para guardar no banco. */
export function encryptSecret(plain: string, key?: Buffer): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", derived("encrypt", key), iv);
  const data = Buffer.concat([cipher.update(plain, "utf8"), cipher.final()]);
  return `${VERSION}:${Buffer.concat([iv, cipher.getAuthTag(), data]).toString("base64")}`;
}

export function decryptSecret(stored: string, key?: Buffer): string {
  const [version, payload] = stored.split(":", 2);
  if (version !== VERSION || !payload) throw new SecretError("Formato de segredo desconhecido.");
  const raw = Buffer.from(payload, "base64");
  if (raw.length < 29) throw new SecretError("Segredo corrompido.");
  try {
    const decipher = createDecipheriv("aes-256-gcm", derived("encrypt", key), raw.subarray(0, 12));
    decipher.setAuthTag(raw.subarray(12, 28));
    return Buffer.concat([decipher.update(raw.subarray(28)), decipher.final()]).toString("utf8");
  } catch {
    throw new SecretError("Não foi possível ler o segredo (chave errada ou dado alterado).");
  }
}

const FILE_MAGIC = Buffer.from("KXBK1");

/** Cifra um arquivo (backup do banco). Formato: "KXBK1" + iv (12) + etiqueta (16) + dados. */
export function encryptFile(data: Buffer, key?: Buffer): Buffer {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", derived("backup", key), iv);
  cipher.setAAD(FILE_MAGIC);
  const body = Buffer.concat([cipher.update(data), cipher.final()]);
  return Buffer.concat([FILE_MAGIC, iv, cipher.getAuthTag(), body]);
}

export function decryptFile(stored: Buffer, key?: Buffer): Buffer {
  if (stored.length < FILE_MAGIC.length + 28 || !stored.subarray(0, FILE_MAGIC.length).equals(FILE_MAGIC)) {
    throw new SecretError("Este arquivo não é um backup criptografado do Kernyx.");
  }
  const start = FILE_MAGIC.length;
  try {
    const decipher = createDecipheriv("aes-256-gcm", derived("backup", key), stored.subarray(start, start + 12));
    decipher.setAAD(FILE_MAGIC);
    decipher.setAuthTag(stored.subarray(start + 12, start + 28));
    return Buffer.concat([decipher.update(stored.subarray(start + 28)), decipher.final()]);
  } catch {
    throw new SecretError("Não foi possível abrir o backup (SECRET_KEY errada ou arquivo alterado).");
  }
}

const b64url = (data: Buffer | string) => Buffer.from(data).toString("base64url");

/** Texto assinado com prazo (em segundos). O conteúdo NÃO é secreto, só não pode ser alterado. */
export function signToken(payload: Record<string, unknown>, ttlSeconds: number, key?: Buffer, now = Date.now()): string {
  const body = b64url(JSON.stringify({ ...payload, exp: Math.floor(now / 1000) + ttlSeconds }));
  const signature = b64url(createHmac("sha256", derived("sign", key)).update(body).digest());
  return `${body}.${signature}`;
}

/** Confere a assinatura e o prazo. Retorna o conteúdo ou null se for inválido ou vencido. */
export function verifyToken<T extends Record<string, unknown>>(token: string, key?: Buffer, now = Date.now()): T | null {
  const [body, signature, extra] = token.split(".");
  if (!body || !signature || extra !== undefined) return null;
  const expected = createHmac("sha256", derived("sign", key)).update(body).digest();
  const given = Buffer.from(signature, "base64url");
  if (given.length !== expected.length || !timingSafeEqual(given, expected)) return null;
  try {
    const data = JSON.parse(Buffer.from(body, "base64url").toString("utf8")) as T & { exp?: number };
    if (typeof data.exp !== "number" || data.exp * 1000 < now) return null;
    return data;
  } catch {
    return null;
  }
}

/** Texto aleatório seguro (para "state", PKCE e afins). */
export function randomToken(bytes = 32): string {
  return randomBytes(bytes).toString("base64url");
}

/** Resumo SHA-256 (base64url): guardamos o resumo, nunca o valor original. */
export function sha256(value: string): string {
  return createHash("sha256").update(value).digest("base64url");
}

/** Marca HMAC de um valor (ex.: o token contra formulários falsos do painel, preso à sessão). */
export function hmacTag(value: string, purpose: "csrf", key?: Buffer): string {
  return createHmac("sha256", derived(purpose, key)).update(value).digest("base64url");
}

/** Comparação que não vaza informação pelo tempo de resposta. */
export function safeEqual(a: string, b: string): boolean {
  const left = Buffer.from(a);
  const right = Buffer.from(b);
  return left.length === right.length && timingSafeEqual(left, right);
}
