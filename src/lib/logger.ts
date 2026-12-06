// Logger central (pino). Campos sensíveis são ocultados automaticamente,
// mesmo que alguém tente registrar um token por engano.
import pino from "pino";
import { env } from "../config/env.js";

const sensitiveKeys = [
  "token",
  "accessToken",
  "access_token",
  "authorization",
  "password",
  "secret",
  "apiKey",
  "deliveryContent",
  "content",
];

/** Trechos de URL do Discord que levam o token de uma interação ou de um webhook. */
const URL_TOKEN = /\/(webhooks|interactions)\/(\d+)\/[^/?\s]+/g;

/**
 * Erros para o log, sem o que foi enviado ao Discord. O DiscordAPIError guarda o pedido inteiro
 * (requestBody: mensagem e arquivos). Quando uma DM de entrega falha (DM fechada é comum), isso
 * levaria as chaves, links e arquivos vendidos para o log. Os tokens nas URLs também saem.
 */
export function serializeError(err: unknown): unknown {
  const serialized = pino.stdSerializers.err(err as Error) as Record<string, unknown> | null;
  // Promise.reject(null) e afins: nada a limpar (e apagar campo de null derrubaria o processo).
  if (!serialized || typeof serialized !== "object") return serialized;
  delete serialized.requestBody;
  for (const key of ["url", "message", "stack"]) {
    if (typeof serialized[key] === "string") serialized[key] = (serialized[key] as string).replace(URL_TOKEN, "/$1/$2/[OCULTO]");
  }
  return serialized;
}

export const logger = pino({
  level: env.LOG_LEVEL,
  serializers: { err: serializeError },
  redact: {
    paths: sensitiveKeys.flatMap((key) => [key, `*.${key}`, `*.*.${key}`]),
    censor: "[OCULTO]",
  },
  ...(env.NODE_ENV === "development"
    ? {
        transport: {
          target: "pino-pretty",
          options: { colorize: true, translateTime: "SYS:dd/mm HH:MM:ss", ignore: "pid,hostname" },
        },
      }
    : {}),
});
