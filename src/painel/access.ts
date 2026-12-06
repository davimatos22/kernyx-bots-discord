// Quem pode ver cada loja no painel: confere no Discord, com o token do bot daquela loja, se a pessoa
// está no servidor e é admin ou equipe (mesma regra do bot, em computeStaffAccess). O resultado fica
// guardado por pouco tempo; as ações pedem a conferência na hora (fresh).
import { logger } from "../lib/logger.js";
import { readSettings } from "../modules/settings/settings.service.js";
import { computeStaffAccess, type StaffLevel } from "../modules/staff/staff-access.js";
import { tenantDiscordCredentials } from "../modules/tenants/tenant-registry.js";
import type { PainelStore } from "./stores.js";

export type FetchLike = (url: string, init?: RequestInit) => Promise<Response>;

/** O Discord não respondeu agora (a página pede para tentar de novo). */
export class AccessUnavailableError extends Error {
  constructor(message = "Discord indisponível") {
    super(message);
  }
}

/** O bot da loja não está mais no servidor dela: não dá para conferir quem é da equipe. */
export class BotNotInGuildError extends AccessUnavailableError {
  constructor() {
    super("O bot não está no servidor da loja");
  }
}

export interface AccessResolver {
  levelFor(userId: string, store: PainelStore, options?: { fresh?: boolean }): Promise<StaffLevel | null>;
}

const DISCORD_API = "https://discord.com/api/v10";
const DEFAULT_TTL_MS = 5 * 60_000;
/** Consultas ao Discord ao mesmo tempo, no painel todo ("Minhas lojas" faz até 3 por loja). */
const MAX_PARALLEL = 4;
/** Espera máxima pedida por um 429 para tentar de novo (acima disso, "tente em instantes"). */
const MAX_RETRY_WAIT_MS = 5_000;

let active = 0;
const waiting: (() => void)[] = [];

/** Fila simples: no máximo MAX_PARALLEL consultas ao mesmo tempo; quem termina passa a vez ao próximo. */
async function inSlot<T>(work: () => Promise<T>): Promise<T> {
  if (active < MAX_PARALLEL) active += 1;
  else await new Promise<void>((resolve) => waiting.push(resolve));
  try {
    return await work();
  } finally {
    const next = waiting.shift();
    if (next) next();
    else active -= 1;
  }
}

/** Quanto o Discord pediu para esperar num 429 (corpo `retry_after` ou cabeçalho, em segundos). */
async function retryAfterMs(response: Response): Promise<number> {
  const body = (await response
    .clone()
    .json()
    .catch(() => null)) as { retry_after?: unknown } | null;
  const seconds = typeof body?.retry_after === "number" ? body.retry_after : Number(response.headers.get("retry-after") ?? 1);
  return Number.isFinite(seconds) && seconds >= 0 ? Math.ceil(seconds * 1000) : 1000;
}

/**
 * GET na API do Discord com o token do bot da loja (só no servidor), dentro da fila. Num 429, espera o que o
 * Discord pediu (até 5 s) e tenta uma vez de novo. Sem resposta → AccessUnavailableError.
 */
export async function discordGet(fetchImpl: FetchLike, token: string, path: string): Promise<Response> {
  const once = () =>
    inSlot(() =>
      fetchImpl(`${DISCORD_API}${path}`, {
        headers: { authorization: `Bot ${token}` },
        signal: AbortSignal.timeout(10_000),
      }),
    );
  try {
    const first = await once();
    if (first.status !== 429) return first;
    const wait = await retryAfterMs(first);
    if (wait > MAX_RETRY_WAIT_MS) throw new AccessUnavailableError("Discord pediu para esperar");
    logger.warn({ wait }, "O Discord pediu para esperar (429) numa consulta do painel; tentando de novo.");
    await new Promise((resolve) => setTimeout(resolve, wait));
    return await once();
  } catch (err) {
    if (err instanceof AccessUnavailableError) throw err;
    logger.warn({ err }, "O Discord não respondeu a uma consulta do painel.");
    throw new AccessUnavailableError();
  }
}

/** Resposta de "servidor desconhecido" ou "sem acesso" ao servidor: o bot saiu (ou foi tirado) dele. */
async function botOutOfGuild(response: Response): Promise<boolean> {
  if (response.status !== 404 && response.status !== 403) return false;
  const code = ((await response
    .clone()
    .json()
    .catch(() => null)) as { code?: unknown } | null)?.code;
  return code === 10004 || code === 50001;
}

interface GuildInfo {
  ownerId: string;
  roles: { id: string; permissions: string }[];
  at: number;
}

export function discordAccessResolver(options: { fetch?: FetchLike; ttlMs?: number; now?: () => number } = {}): AccessResolver {
  const fetchImpl = options.fetch ?? fetch;
  const ttl = options.ttlMs ?? DEFAULT_TTL_MS;
  const now = options.now ?? Date.now;
  const levels = new Map<string, { level: StaffLevel | null; at: number }>();
  const guilds = new Map<string, GuildInfo>();

  const call = (token: string, path: string) => discordGet(fetchImpl, token, path);

  async function guildInfo(store: PainelStore, token: string, guildId: string, fresh: boolean): Promise<GuildInfo> {
    const cached = guilds.get(store.id);
    if (cached && !fresh && now() - cached.at < ttl) return cached;
    const [guild, roles] = await Promise.all([call(token, `/guilds/${guildId}`), call(token, `/guilds/${guildId}/roles`)]);
    if (!guild.ok || !roles.ok) throw new AccessUnavailableError();
    const info: GuildInfo = {
      ownerId: String(((await guild.json()) as { owner_id?: string }).owner_id ?? ""),
      roles: ((await roles.json()) as { id: string; permissions: string }[]).map((r) => ({ id: r.id, permissions: String(r.permissions) })),
      at: now(),
    };
    guilds.set(store.id, info);
    return info;
  }

  return {
    async levelFor(userId, store, { fresh = false } = {}) {
      const key = `${store.id}:${userId}`;
      const cached = levels.get(key);
      if (cached && !fresh && now() - cached.at < ttl) return cached.level;

      const credentials = tenantDiscordCredentials(store.tenant);
      if (!credentials) return null;
      const member = await call(credentials.token, `/guilds/${credentials.guildId}/members/${userId}`);
      let level: StaffLevel | null = null;
      if (await botOutOfGuild(member)) {
        logger.warn({ store: store.id }, "O bot da loja não está no servidor dela (painel).");
        throw new BotNotInGuildError();
      }
      if (member.status === 404) {
        level = null;
      } else if (!member.ok) {
        throw new AccessUnavailableError();
      } else {
        const memberRoleIds = (((await member.json()) as { roles?: string[] }).roles ?? []).map(String);
        const [guild, settings] = await Promise.all([guildInfo(store, credentials.token, credentials.guildId, fresh), readSettings(store.db)]);
        level = computeStaffAccess({
          userId,
          guildId: credentials.guildId,
          ownerId: guild.ownerId,
          memberRoleIds,
          roles: guild.roles,
          adminRoleId: settings.adminRoleId,
          supportRoleId: settings.supportRoleId,
        });
      }
      levels.set(key, { level, at: now() });
      if (levels.size > 5_000) levels.clear();
      return level;
    },
  };
}
