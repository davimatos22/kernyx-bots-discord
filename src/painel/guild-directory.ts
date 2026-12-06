// Canais e cargos do servidor de cada loja, para os campos de escolha dos formulários do painel. Lidos
// com o token do bot daquela loja (só no servidor) e guardados por pouco tempo. Só ajudam a escolher:
// quem confere de verdade se o canal/cargo serve é o bot, ao executar o comando.
import { ChannelType } from "discord.js";
import { tenantDiscordCredentials } from "../modules/tenants/tenant-registry.js";
import { discordGet, type FetchLike } from "./access.js";
import type { PainelStore } from "./stores.js";

interface DirectoryRole {
  id: string;
  name: string;
  /** Cargo de bot/integração (não serve para nada aqui). */
  managed: boolean;
  position: number;
}

interface DirectoryChannel {
  id: string;
  name: string;
  kind: "text" | "category";
  /** Categoria em que o canal está (nome), para mostrar no campo. */
  parent: string | null;
}

export interface Directory {
  roles: DirectoryRole[];
  channels: DirectoryChannel[];
}

export interface GuildDirectory {
  /** null = o Discord não respondeu agora (o formulário pede para recarregar). */
  lookup(store: PainelStore): Promise<Directory | null>;
}

const TTL_MS = 60_000;

export function discordGuildDirectory(options: { fetch?: FetchLike; now?: () => number } = {}): GuildDirectory {
  const fetchImpl = options.fetch ?? fetch;
  const now = options.now ?? Date.now;
  const cache = new Map<string, { directory: Directory; at: number }>();
  return {
    async lookup(store) {
      const cached = cache.get(store.id);
      if (cached && now() - cached.at < TTL_MS) return cached.directory;
      const credentials = tenantDiscordCredentials(store.tenant);
      if (!credentials) return null;
      try {
        const [roles, channels] = await Promise.all([
          discordGet(fetchImpl, credentials.token, `/guilds/${credentials.guildId}/roles`),
          discordGet(fetchImpl, credentials.token, `/guilds/${credentials.guildId}/channels`),
        ]);
        if (!roles.ok || !channels.ok) return null;
        const rawRoles = (await roles.json()) as { id: string; name: string; managed?: boolean; position?: number }[];
        const rawChannels = (await channels.json()) as { id: string; name: string; type: number; parent_id?: string | null; position?: number }[];
        const categories = new Map(rawChannels.filter((c) => c.type === ChannelType.GuildCategory).map((c) => [c.id, c.name]));
        const directory: Directory = {
          roles: rawRoles
            .filter((r) => r.id !== credentials.guildId)
            .map((r) => ({ id: String(r.id), name: r.name, managed: Boolean(r.managed), position: r.position ?? 0 }))
            .sort((a, b) => b.position - a.position),
          channels: rawChannels
            .filter((c) => c.type === ChannelType.GuildText || c.type === ChannelType.GuildAnnouncement || c.type === ChannelType.GuildCategory)
            .sort((a, b) => (a.position ?? 0) - (b.position ?? 0))
            .map((c) => ({
              id: String(c.id),
              name: c.name,
              kind: c.type === ChannelType.GuildCategory ? "category" : "text",
              parent: c.parent_id ? (categories.get(c.parent_id) ?? null) : null,
            })),
        };
        cache.set(store.id, { directory, at: now() });
        return directory;
      } catch {
        return null;
      }
    },
  };
}
