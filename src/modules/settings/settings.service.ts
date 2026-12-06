// Lê e grava configurações no banco, com cache em memória.
import { type Db, prisma } from "../../database/client.js";
import { Prisma } from "../../generated/prisma/client.js";
import { ValidationError } from "../../lib/errors.js";
import { logger } from "../../lib/logger.js";
import { isSettingKey, settingsSchema, type SettingKey, type Settings } from "./settings.definitions.js";

let cache: Settings | null = null;
let cachedAt = 0;
/**
 * O Kex e a Nyx leem o mesmo banco: o cache dura pouco para cada um ver
 * logo o que o outro mudou (ex.: canal de logs, cargos da equipe).
 */
const CACHE_MS = 15_000;

export async function getSettings(): Promise<Settings> {
  if (cache && Date.now() - cachedAt < CACHE_MS) return cache;
  cache = await readSettings();
  cachedAt = Date.now();
  return cache;
}

/**
 * Lê as configurações direto do banco, sem cache. O painel web usa com o banco de cada loja
 * (o cache de getSettings é do processo e não separa lojas).
 */
export async function readSettings(db: Db = prisma): Promise<Settings> {
  return parseSettings(await db.setting.findMany());
}

/** Valida campo a campo: um valor corrompido volta ao padrão sem derrubar o resto. */
export function parseSettings(rows: { key: string; value: unknown }[]): Settings {
  const result: Record<string, unknown> = { ...settingsSchema.parse({}) };
  for (const row of rows) {
    if (!isSettingKey(row.key)) continue;
    const parsed = settingsSchema.shape[row.key].safeParse(row.value);
    if (parsed.success) {
      result[row.key] = parsed.data;
    } else {
      logger.warn({ key: row.key }, "Configuração inválida no banco; usando o valor padrão.");
    }
  }
  return result as Settings;
}

/** Grava várias configurações de uma vez, validando cada uma. */
export async function updateSettings(changes: Partial<Settings>, actorId: string | null): Promise<Settings> {
  const entries = Object.entries(changes) as [SettingKey, unknown][];
  for (const [key, value] of entries) {
    const parsed = settingsSchema.shape[key].safeParse(value);
    if (!parsed.success) {
      throw new ValidationError(`Valor inválido para a configuração "${key}".`);
    }
  }

  await prisma.$transaction(
    entries.map(([key, value]) => {
      const jsonValue = value === null ? Prisma.JsonNull : (value as Prisma.InputJsonValue);
      return prisma.setting.upsert({
        where: { key },
        create: { key, value: jsonValue, updatedBy: actorId },
        update: { value: jsonValue, updatedBy: actorId },
      });
    }),
  );

  cache = null;
  return getSettings();
}

export function clearSettingsCache(): void {
  cache = null;
}
