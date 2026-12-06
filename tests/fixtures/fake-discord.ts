// Discord simulado para testar o bot de ponta a ponta sem sair do computador.
//
// O bot usa o discord.js de verdade (as mesmas classes de interação, canais, cargos e mensagens),
// mas toda chamada à API do Discord cai aqui: o "servidor" guarda canais, cargos, membros e
// mensagens em memória, responde como o Discord e avisa o discord.js das mudanças (como o gateway faz).
// Nada é enviado ao Discord: qualquer rota que não conhecemos fica anotada em `unknownRoutes`.
import { ChannelType, Client, ClientUser, GatewayIntentBits, PermissionFlagsBits } from "discord.js";

export const ALL_PERMISSIONS = Object.values(PermissionFlagsBits).reduce((a, b) => a | b, 0n);
const EVERYONE_PERMISSIONS =
  PermissionFlagsBits.ViewChannel |
  PermissionFlagsBits.SendMessages |
  PermissionFlagsBits.ReadMessageHistory |
  PermissionFlagsBits.UseApplicationCommands |
  PermissionFlagsBits.AddReactions |
  PermissionFlagsBits.AttachFiles |
  PermissionFlagsBits.EmbedLinks |
  PermissionFlagsBits.Connect |
  PermissionFlagsBits.Speak;

/** Uma imagem PNG de 1x1 (para fotos e anexos de teste). */
export const PNG_1PX = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
  "base64",
);

type Json = Record<string, unknown>;

export interface RawUser {
  id: string;
  username: string;
  global_name: string | null;
  discriminator: string;
  avatar: string | null;
  bot?: boolean;
}

export interface FakeMessage extends Json {
  id: string;
  channel_id: string;
  author: RawUser;
  content: string;
  components: Json[];
  embeds: Json[];
  flags: number;
  attachments: Json[];
  /** Quem enxerga (mensagem efêmera): só essa pessoa. */
  visibleTo?: string;
  /** Mensagem no privado (DM) de quem. */
  dmOf?: string;
}

export interface Modal {
  custom_id: string;
  title: string;
  components: Json[];
}

/** O que aconteceu numa interação (respostas, telas, formulários). */
export interface InteractionRecord {
  token: string;
  userId: string;
  callbacks: { type: number; data?: Json }[];
  /** Mensagens que a interação criou ou editou (em ordem). */
  messages: FakeMessage[];
  modal?: Modal;
}

let seq = 1_400_000_000_000_000_000n;
export function snowflake(): string {
  seq += 1n;
  return seq.toString();
}

function user(id: string, username: string, bot = false): RawUser {
  return { id, username, global_name: username, discriminator: "0", avatar: null, ...(bot ? { bot: true } : {}) };
}

function json(status: number, body?: unknown): Response {
  if (status === 204 || body === undefined) return new Response(null, { status: 204 });
  return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
}

function notFound(message = "Unknown", code = 10003): Response {
  return json(404, { message, code });
}

export class FakeDiscord {
  readonly guildId: string;
  readonly botId: string;
  readonly ownerId = "300000000000000001";
  readonly staffId = "300000000000000002";
  readonly customerId = "300000000000000003";
  readonly customer2Id = "300000000000000004";

  readonly users = new Map<string, RawUser>();
  readonly roles = new Map<string, Json>();
  readonly channels = new Map<string, Json>();
  readonly members = new Map<string, Json>();
  readonly messages = new Map<string, FakeMessage>();
  readonly bans = new Set<string>();
  readonly dmChannels = new Map<string, string>(); // userId → channelId
  readonly interactions = new Map<string, InteractionRecord>();
  readonly sourceMessage = new Map<string, string>(); // token → id da mensagem do botão
  readonly originalMessage = new Map<string, string>(); // token → @original
  readonly unknownRoutes: string[] = [];
  /**
   * Falhas simuladas: cada pedido que bate com `method` + `path` recebe o `status` (ex.: 500 = Discord instável).
   * `times` limita quantas vezes falha (sem `times`, falha sempre até ser removida).
   */
  readonly failures: { method?: string; path: RegExp; status: number; code?: number; times?: number; retryAfter?: number }[] = [];
  readonly requests: string[] = [];
  readonly registeredCommands: Json[] = [];
  client!: Client;

  readonly adminRoleId = snowflake();
  readonly staffRoleId = snowflake();
  readonly botRoleId = snowflake();
  readonly planRoleId = snowflake();
  readonly memberRoleId = snowflake();

  constructor(options: { guildId: string; botId: string }) {
    this.guildId = options.guildId;
    this.botId = options.botId;
    for (const u of [
      user(this.ownerId, "dono"),
      user(this.staffId, "equipe"),
      user(this.customerId, "cliente"),
      user(this.customer2Id, "cliente2"),
      user(this.botId, "Kex", true),
    ]) {
      this.users.set(u.id, u);
    }
    const role = (id: string, name: string, permissions: bigint, position: number, managed = false) =>
      this.roles.set(id, {
        id,
        name,
        permissions: permissions.toString(),
        position,
        color: 0,
        colors: { primary_color: 0, secondary_color: null, tertiary_color: null },
        hoist: false,
        managed,
        mentionable: false,
        flags: 0,
        icon: null,
        unicode_emoji: null,
        ...(managed ? { tags: { bot_id: this.botId } } : {}),
      });
    role(this.guildId, "@everyone", EVERYONE_PERMISSIONS, 0);
    role(this.memberRoleId, "Membro", 0n, 1);
    role(this.planRoleId, "Plano Teste", 0n, 2);
    role(this.staffRoleId, "Equipe", PermissionFlagsBits.ManageGuild | PermissionFlagsBits.ManageMessages, 3);
    role(this.adminRoleId, "Admin", PermissionFlagsBits.Administrator, 4);
    role(this.botRoleId, "Kex", PermissionFlagsBits.Administrator, 10, true);

    const member = (id: string, roles: string[]) =>
      this.members.set(id, {
        user: this.users.get(id),
        roles,
        nick: null,
        avatar: null,
        joined_at: new Date(Date.now() - 30 * 86_400_000).toISOString(),
        deaf: false,
        mute: false,
        flags: 0,
        pending: false,
        communication_disabled_until: null,
      });
    member(this.ownerId, [this.adminRoleId]);
    member(this.staffId, [this.staffRoleId]);
    member(this.customerId, []);
    member(this.customer2Id, []);
    member(this.botId, [this.botRoleId]);

    this.addChannel({ name: "geral", type: ChannelType.GuildText });
    this.addChannel({ name: "equipe", type: ChannelType.GuildText });
  }

  // -------------------------------------------------------------------
  // Estado
  // -------------------------------------------------------------------

  addChannel(data: Json): Json {
    const id = snowflake();
    const channel: Json = {
      id,
      guild_id: this.guildId,
      type: ChannelType.GuildText,
      name: "canal",
      position: this.channels.size,
      permission_overwrites: [],
      parent_id: null,
      topic: null,
      nsfw: false,
      rate_limit_per_user: 0,
      last_message_id: null,
      flags: 0,
      ...data,
    };
    if (channel.type === ChannelType.GuildCategory) delete channel.parent_id;
    this.channels.set(channel.id as string, channel);
    return channel;
  }

  /** Coloca a pessoa de volta no servidor (depois de expulsa ou banida pelos testes de moderação). */
  ensureMember(userId: string): void {
    this.bans.delete(userId);
    if (this.members.has(userId)) return;
    const member: Json = {
      user: this.users.get(userId),
      roles: [],
      nick: null,
      avatar: null,
      joined_at: new Date().toISOString(),
      deaf: false,
      mute: false,
      flags: 0,
      pending: false,
      communication_disabled_until: null,
    };
    this.members.set(userId, member);
    this.client.guilds.cache.get(this.guildId)?.members._add({ ...member } as never);
  }

  channelByName(name: string): Json | undefined {
    return [...this.channels.values()].find((c) => c.name === name);
  }

  textChannels(): Json[] {
    return [...this.channels.values()].filter((c) => c.type === ChannelType.GuildText && !c.recipients);
  }

  /** Permissões de um membro no servidor (sem contar canais). */
  memberPermissions(userId: string): bigint {
    if (userId === this.ownerId) return ALL_PERMISSIONS;
    const member = this.members.get(userId);
    let perms = BigInt(this.roles.get(this.guildId)!.permissions as string);
    for (const roleId of (member?.roles as string[]) ?? []) perms |= BigInt((this.roles.get(roleId)?.permissions as string) ?? "0");
    return perms & PermissionFlagsBits.Administrator ? ALL_PERMISSIONS : perms;
  }

  guildPayload(): Json {
    return {
      id: this.guildId,
      name: "Loja Teste",
      icon: null,
      splash: null,
      discovery_splash: null,
      banner: null,
      description: null,
      owner_id: this.ownerId,
      afk_channel_id: null,
      afk_timeout: 300,
      verification_level: 1,
      default_message_notifications: 1,
      explicit_content_filter: 2,
      mfa_level: 0,
      system_channel_id: null,
      system_channel_flags: 0,
      rules_channel_id: null,
      public_updates_channel_id: null,
      safety_alerts_channel_id: null,
      vanity_url_code: null,
      premium_tier: 0,
      premium_subscription_count: 0,
      preferred_locale: "pt-BR",
      nsfw_level: 0,
      premium_progress_bar_enabled: false,
      features: [],
      roles: [...this.roles.values()],
      emojis: [],
      stickers: [],
      member_count: this.members.size,
      large: false,
      unavailable: false,
      joined_at: new Date().toISOString(),
      max_members: 500000,
      max_video_channel_users: 25,
      application_id: null,
    };
  }

  // -------------------------------------------------------------------
  // Cliente do discord.js ligado a este Discord
  // -------------------------------------------------------------------

  createClient(): Client {
    const client = new Client({
      intents: [GatewayIntentBits.Guilds, GatewayIntentBits.GuildMembers, GatewayIntentBits.GuildModeration],
      allowedMentions: { parse: [] },
      rest: {
        // Sem esperas de "limite de requisições" e sem nada saindo do computador.
        makeRequest: (url: string, init: RequestInit) => this.request(url, init) as never,
        retries: 0,
        timeout: 5_000,
      },
    });
    client.token = "fake-token";
    client.rest.setToken("fake-token");
    client.user = new ClientUser(client, this.users.get(this.botId)!);
    // Pronto: comandos e telas funcionam como com o bot ligado.
    (client as unknown as { readyTimestamp: number }).readyTimestamp = Date.now();
    (client.ws as unknown as { status: number }).status = 0;
    // Uma conexão (shard) pronta, como no bot de verdade depois de logar.
    (client.ws.shards as unknown as Map<number, unknown>).set(0, { id: 0, status: 0, ping: 0 });
    client.guilds._add({
      ...this.guildPayload(),
      channels: [...this.channels.values()].filter((c) => !c.recipients),
      members: [...this.members.values()],
      threads: [],
      presences: [],
      voice_states: [],
      stage_instances: [],
      guild_scheduled_events: [],
      soundboard_sounds: [],
    } as never);
    this.client = client;
    return client;
  }

  get guild() {
    return this.client.guilds.cache.get(this.guildId)!;
  }

  // -------------------------------------------------------------------
  // API (REST)
  // -------------------------------------------------------------------

  private async readBody(init: RequestInit): Promise<{ body: Json | null; files: { name: string; data: Buffer }[] }> {
    const raw = init.body as unknown;
    if (raw == null) return { body: null, files: [] };
    if (typeof raw === "string") return { body: raw ? (JSON.parse(raw) as Json) : null, files: [] };
    if (raw instanceof FormData) {
      const files: { name: string; data: Buffer }[] = [];
      let body: Json | null = null;
      for (const [key, value] of raw.entries()) {
        if (key === "payload_json") body = JSON.parse(String(value)) as Json;
        else if (value instanceof Blob) files.push({ name: (value as File).name ?? key, data: Buffer.from(await value.arrayBuffer()) });
      }
      return { body, files };
    }
    if (raw instanceof Uint8Array) return { body: JSON.parse(Buffer.from(raw).toString("utf8")) as Json, files: [] };
    return { body: null, files: [] };
  }

  async request(url: string, init: RequestInit): Promise<Response> {
    const { pathname, searchParams } = new URL(url);
    const path = decodeURIComponent(pathname).replace(/^\/api\/v\d+/, "");
    const method = (init.method ?? "GET").toUpperCase();
    const { body, files } = await this.readBody(init);
    this.requests.push(`${method} ${path}`);
    const failure = this.failures.find((f) => (!f.method || f.method === method) && f.path.test(path) && (f.times === undefined || f.times > 0));
    if (failure) {
      if (failure.times !== undefined) failure.times -= 1;
      return json(failure.status, { message: "Falha simulada do Discord", code: failure.code ?? 0, ...(failure.retryAfter !== undefined ? { retry_after: failure.retryAfter } : {}) });
    }
    try {
      const response = this.route(method, path, body ?? {}, files, searchParams);
      if (response) return response;
    } catch (err) {
      this.unknownRoutes.push(`ERRO ${method} ${path}: ${(err as Error).stack?.split("\n").slice(0, 3).join(" | ")}`);
      return json(500, { message: String(err), code: 0 });
    }
    this.unknownRoutes.push(`${method} ${path}`);
    return notFound("Unknown route (Discord simulado)", 0);
  }

  private messagePayload(channelId: string, body: Json, files: { name: string; data: Buffer }[], extra: Partial<FakeMessage> = {}): FakeMessage {
    const attachments = ((body.attachments as Json[]) ?? []).map((a, index) => {
      const file = files[Number(a.id ?? index)] ?? files[index];
      return {
        id: snowflake(),
        filename: (a.filename as string) ?? file?.name ?? "arquivo",
        size: file?.data.length ?? 0,
        url: `https://cdn.discordapp.test/attachments/${channelId}/${(a.filename as string) ?? file?.name}`,
        proxy_url: `https://media.discordapp.test/${(a.filename as string) ?? file?.name}`,
        content_type: "image/png",
      };
    });
    return {
      id: snowflake(),
      channel_id: channelId,
      ...(this.channels.get(channelId)?.guild_id ? { guild_id: this.guildId } : {}),
      author: this.users.get(this.botId)!,
      content: (body.content as string) ?? "",
      components: (body.components as Json[]) ?? [],
      embeds: (body.embeds as Json[]) ?? [],
      flags: Number(body.flags ?? 0),
      attachments,
      timestamp: new Date().toISOString(),
      edited_timestamp: null,
      tts: false,
      mention_everyone: false,
      mentions: [],
      mention_roles: [],
      pinned: false,
      type: 0,
      ...extra,
    };
  }

  private editMessage(message: FakeMessage, body: Json, files: { name: string; data: Buffer }[]): FakeMessage {
    if ("content" in body) message.content = (body.content as string) ?? "";
    if ("components" in body) message.components = (body.components as Json[]) ?? [];
    if ("embeds" in body) message.embeds = (body.embeds as Json[]) ?? [];
    if ("flags" in body && body.flags != null) message.flags = (message.flags & 64) | Number(body.flags);
    if ("attachments" in body || files.length > 0) {
      const kept = ((body.attachments as Json[]) ?? []).filter((a) => a.id && message.attachments.some((m) => m.id === a.id));
      const fresh = this.messagePayload(message.channel_id, { attachments: ((body.attachments as Json[]) ?? []).filter((a) => !kept.includes(a)) }, files).attachments;
      message.attachments = [...message.attachments.filter((m) => kept.some((k) => k.id === m.id)), ...fresh];
    }
    message.edited_timestamp = new Date().toISOString();
    return message;
  }

  private record(token: string): InteractionRecord | undefined {
    return this.interactions.get(token);
  }

  /** Avisa o discord.js de uma mudança, como o gateway do Discord faria. */
  private gateway(action: string, data: Json): void {
    const actions = this.client.actions as unknown as Record<string, { handle(data: Json, shard?: unknown): unknown }>;
    actions[action]?.handle(data, { id: 0, status: 0 });
  }

  private memberPayload(userId: string): Json | undefined {
    const member = this.members.get(userId);
    return member ? { ...member, guild_id: this.guildId } : undefined;
  }

  private route(method: string, path: string, body: Json, files: { name: string; data: Buffer }[], query: URLSearchParams): Response | null {
    let m: RegExpExecArray | null;

    // Respostas às interações.
    m = /^\/interactions\/(\d+)\/([^/]+)\/callback$/.exec(path);
    if (m && method === "POST") {
      const token = m[2]!;
      const rec = this.record(token);
      if (!rec) return notFound("Unknown interaction", 10062);
      if (rec.callbacks.some((c) => c.type !== 8)) return json(400, { message: "Interaction has already been acknowledged.", code: 40060 });
      const type = Number(body.type);
      const data = (body.data as Json) ?? {};
      rec.callbacks.push({ type, data });
      let message: FakeMessage | undefined;
      if (type === 4 || type === 5) {
        const channelId = (rec as InteractionRecord & { channelId: string }).channelId;
        message = this.messagePayload(channelId, data, files, {
          interaction_metadata: { id: m[1], type: 2, user: this.users.get(rec.userId), authorizing_integration_owners: { 0: this.guildId } },
          webhook_id: this.botId,
          application_id: this.botId,
        } as Partial<FakeMessage>);
        if (type === 5) message.flags |= 128; // "pensando..."
        if (message.flags & 64) message.visibleTo = rec.userId;
        this.messages.set(message.id, message);
        this.originalMessage.set(token, message.id);
        rec.messages.push(message);
      } else if (type === 6 || type === 7) {
        const sourceId = this.sourceMessage.get(token);
        const source = sourceId ? this.messages.get(sourceId) : undefined;
        if (!source) return json(400, { message: "Sem mensagem para atualizar", code: 50035 });
        this.originalMessage.set(token, source.id);
        if (type === 7) {
          message = this.editMessage(source, data, files);
          rec.messages.push(message);
        }
      } else if (type === 9) {
        rec.modal = data as unknown as Modal;
      } else if (type === 8) {
        // Autocomplete: as opções ficam em callbacks.
      }
      if (query.get("with_response") === "true") {
        return json(200, {
          interaction: { id: m[1], type: 2, activity_instance_id: null, response_message_id: message?.id, response_message_loading: type === 5, response_message_ephemeral: Boolean(message && message.flags & 64) },
          resource: message ? { type, message } : { type },
        });
      }
      return json(204);
    }

    m = /^\/webhooks\/(\d+)\/([^/]+)\/messages\/(@original|\d+)$/.exec(path);

    if (m) {
      const token = m[2]!;
      const rec = this.record(token);
      const id = m[3] === "@original" ? this.originalMessage.get(token) : m[3]!;
      const message = id ? this.messages.get(id) : undefined;
      if (!rec || !message) return notFound("Unknown Message", 10008);
      if (method === "GET") return json(200, message);
      if (method === "DELETE") {
        this.messages.delete(message.id);
        return json(204);
      }
      if (method === "PATCH") {
        message.flags &= ~128;
        this.editMessage(message, body, files);
        rec.messages.push(message);
        return json(200, message);
      }
    }

    m = /^\/webhooks\/(\d+)\/([^/]+)$/.exec(path);

    if (m && method === "POST") {
      const rec = this.record(m[2]!);
      if (!rec) return notFound("Unknown Webhook", 10015);
      const channelId = (rec as InteractionRecord & { channelId: string }).channelId;
      const message = this.messagePayload(channelId, body, files, { webhook_id: this.botId } as Partial<FakeMessage>);
      if (message.flags & 64) message.visibleTo = rec.userId;
      this.messages.set(message.id, message);
      rec.messages.push(message);
      return json(200, message);
    }

    // Mensagens.
    m = /^\/channels\/(\d+)\/messages$/.exec(path);
    if (m) {
      const channel = this.channels.get(m[1]!);
      if (!channel) return notFound("Unknown Channel", 10003);
      if (method === "POST") {
        const message = this.messagePayload(channel.id as string, body, files);
        if (channel.recipients) message.dmOf = (channel.recipients as RawUser[])[0]!.id;
        this.messages.set(message.id, message);
        channel.last_message_id = message.id;
        return json(200, message);
      }
      if (method === "GET") {
        const list = [...this.messages.values()].filter((msg) => msg.channel_id === channel.id && !msg.visibleTo).reverse();
        return json(200, list.slice(0, Number(query.get("limit") ?? 50)));
      }
    }
    m = /^\/channels\/(\d+)\/messages\/bulk-delete$/.exec(path);
    if (m && method === "POST") {
      for (const id of (body.messages as string[]) ?? []) this.messages.delete(id);
      return json(204);
    }
    m = /^\/channels\/(\d+)\/messages\/(\d+)$/.exec(path);
    if (m) {
      const message = this.messages.get(m[2]!);
      if (!message || message.channel_id !== m[1]) return notFound("Unknown Message", 10008);
      if (method === "GET") return json(200, message);
      if (method === "PATCH") return json(200, this.editMessage(message, body, files));
      if (method === "DELETE") {
        this.messages.delete(message.id);
        return json(204);
      }
    }
    m = /^\/channels\/(\d+)\/messages\/(\d+)\/reactions\//.exec(path);
    if (m) return json(204);
    m = /^\/channels\/(\d+)\/pins\/(\d+)$/.exec(path) ?? /^\/channels\/(\d+)\/messages\/pins\/(\d+)$/.exec(path);
    if (m) return json(204);
    m = /^\/channels\/(\d+)\/typing$/.exec(path);
    if (m) return json(204);

    // Canais.
    m = /^\/channels\/(\d+)$/.exec(path);
    if (m) {
      const channel = this.channels.get(m[1]!);
      if (!channel) return notFound("Unknown Channel", 10003);
      if (method === "GET") return json(200, channel);
      if (method === "PATCH") {
        Object.assign(channel, body);
        this.gateway("ChannelUpdate", channel);
        return json(200, channel);
      }
      if (method === "DELETE") {
        this.channels.delete(channel.id as string);
        this.gateway("ChannelDelete", channel);
        return json(200, channel);
      }
    }
    m = /^\/channels\/(\d+)\/permissions\/(\d+)$/.exec(path);
    if (m) {
      const channel = this.channels.get(m[1]!);
      if (!channel) return notFound("Unknown Channel", 10003);
      const overwrites = (channel.permission_overwrites as Json[]).filter((o) => o.id !== m![2]);
      if (method === "PUT") overwrites.push({ id: m[2], type: body.type ?? 0, allow: String(body.allow ?? "0"), deny: String(body.deny ?? "0") });
      channel.permission_overwrites = overwrites;
      this.gateway("ChannelUpdate", channel);
      return json(204);
    }
    m = /^\/channels\/(\d+)\/invites$/.exec(path);
    if (m && method === "POST") {
      return json(200, { code: "convite-teste", type: 0, channel: { id: m[1], name: "canal", type: 0 }, guild: { id: this.guildId, name: "Loja Teste" }, uses: 0, max_uses: 0, max_age: 0, temporary: false, created_at: new Date().toISOString() });
    }
    m = /^\/channels\/(\d+)\/webhooks$/.exec(path);
    if (m) {
      if (method === "GET") return json(200, []);
      if (method === "POST") return json(200, { id: snowflake(), type: 1, token: "webhook-teste", channel_id: m[1], guild_id: this.guildId, name: body.name ?? "webhook", avatar: null });
    }
    m = /^\/guilds\/(\d+)\/channels$/.exec(path);
    if (m) {
      if (method === "GET") return json(200, [...this.channels.values()].filter((c) => !c.recipients));
      if (method === "POST") {
        const channel = this.addChannel({
          ...body,
          permission_overwrites: ((body.permission_overwrites as Json[]) ?? []).map((o) => ({ ...o, allow: String(o.allow ?? "0"), deny: String(o.deny ?? "0") })),
        });
        this.gateway("ChannelCreate", channel);
        return json(201, channel);
      }
      if (method === "PATCH") {
        for (const change of body as unknown as Json[]) Object.assign(this.channels.get(change.id as string) ?? {}, change);
        return json(204);
      }
    }

    // Cargos.
    m = /^\/guilds\/(\d+)\/roles$/.exec(path);
    if (m) {
      if (method === "GET") return json(200, [...this.roles.values()]);
      if (method === "POST") {
        const id = snowflake();
        const role: Json = {
          id,
          name: body.name ?? "novo cargo",
          permissions: String(body.permissions ?? "0"),
          position: 1,
          color: body.color ?? 0,
          colors: { primary_color: body.color ?? 0, secondary_color: null, tertiary_color: null },
          hoist: Boolean(body.hoist),
          managed: false,
          mentionable: Boolean(body.mentionable),
          flags: 0,
          icon: null,
          unicode_emoji: null,
        };
        this.roles.set(id, role);
        this.gateway("GuildRoleCreate", { guild_id: this.guildId, role });
        return json(200, role);
      }
      if (method === "PATCH") {
        for (const change of body as unknown as Json[]) {
          const role = this.roles.get(change.id as string);
          if (role) {
            role.position = change.position;
            this.gateway("GuildRoleUpdate", { guild_id: this.guildId, role });
          }
        }
        return json(200, [...this.roles.values()]);
      }
    }
    m = /^\/guilds\/(\d+)\/roles\/(\d+)$/.exec(path);
    if (m) {
      const role = this.roles.get(m[2]!);
      if (!role) return notFound("Unknown Role", 10011);
      if (method === "GET") return json(200, role);
      if (method === "PATCH") {
        Object.assign(role, body, body.permissions !== undefined ? { permissions: String(body.permissions) } : {});
        this.gateway("GuildRoleUpdate", { guild_id: this.guildId, role });
        return json(200, role);
      }
      if (method === "DELETE") {
        this.roles.delete(role.id as string);
        this.gateway("GuildRoleDelete", { guild_id: this.guildId, role_id: role.id });
        return json(204);
      }
    }

    // Membros.
    m = /^\/guilds\/(\d+)\/members\/(\d+)\/roles\/(\d+)$/.exec(path);
    if (m) {
      const member = this.members.get(m[2]!);
      if (!member) return notFound("Unknown Member", 10007);
      if (!this.roles.has(m[3]!)) return notFound("Unknown Role", 10011);
      const roles = (member.roles as string[]).filter((r) => r !== m![3]);
      if (method === "PUT") roles.push(m[3]!);
      member.roles = roles;
      this.gateway("GuildMemberUpdate", this.memberPayload(m[2]!)!);
      return json(204);
    }
    m = /^\/guilds\/(\d+)\/members\/(@me|\d+)$/.exec(path);
    if (m) {
      const id = m[2] === "@me" ? this.botId : m[2]!;
      const member = this.members.get(id);
      if (!member) return notFound("Unknown Member", 10007);
      if (method === "GET") return json(200, this.memberPayload(id));
      if (method === "PATCH") {
        Object.assign(member, body);
        this.gateway("GuildMemberUpdate", this.memberPayload(id)!);
        return json(200, this.memberPayload(id));
      }
      if (method === "DELETE") {
        this.members.delete(id);
        this.gateway("GuildMemberRemove", { guild_id: this.guildId, user: member.user as Json });
        return json(204);
      }
    }
    m = /^\/guilds\/(\d+)\/members(\/search)?$/.exec(path);
    if (m && method === "GET") {
      return json(200, [...this.members.keys()].map((id) => this.memberPayload(id)));
    }
    m = /^\/guilds\/(\d+)\/bans\/(\d+)$/.exec(path);
    if (m) {
      if (method === "PUT") {
        this.bans.add(m[2]!);
        this.members.delete(m[2]!);
        return json(204);
      }
      if (method === "DELETE") {
        this.bans.delete(m[2]!);
        return json(204);
      }
      if (method === "GET") return this.bans.has(m[2]!) ? json(200, { user: this.users.get(m[2]!), reason: null }) : notFound("Unknown Ban", 10026);
    }
    m = /^\/guilds\/(\d+)\/bans$/.exec(path);
    if (m && method === "GET") {
      return json(200, [...this.bans].map((id) => ({ user: this.users.get(id), reason: null })));
    }
    m = /^\/guilds\/(\d+)\/audit-logs$/.exec(path);
    if (m && method === "GET") {
      return json(200, { audit_log_entries: [], users: [], integrations: [], webhooks: [], threads: [], application_commands: [], auto_moderation_rules: [], guild_scheduled_events: [] });
    }
    m = /^\/guilds\/(\d+)\/auto-moderation\/rules$/.exec(path);
    if (m) {
      if (method === "GET") return json(200, []);
      if (method === "POST") return json(200, { id: snowflake(), guild_id: this.guildId, creator_id: this.botId, exempt_roles: [], exempt_channels: [], enabled: true, ...body });
    }
    m = /^\/guilds\/(\d+)$/.exec(path);
    if (m) {
      if (method === "GET") return json(200, this.guildPayload());
      if (method === "PATCH") return json(200, { ...this.guildPayload(), ...body });
    }
    m = /^\/guilds\/(\d+)\/(webhooks|invites|integrations|emojis|stickers)$/.exec(path);
    if (m && method === "GET") return json(200, []);

    // Usuários e mensagens privadas.
    if (path === "/users/@me/channels" && method === "POST") {
      const recipient = body.recipient_id as string;
      let id = this.dmChannels.get(recipient);
      if (!id) {
        id = snowflake();
        this.dmChannels.set(recipient, id);
        this.channels.set(id, { id, type: ChannelType.DM, recipients: [this.users.get(recipient) ?? user(recipient, "alguem")], last_message_id: null, flags: 0 });
      }
      return json(200, this.channels.get(id));
    }
    m = /^\/users\/(@me|\d+)$/.exec(path);
    if (m && method === "GET") {
      const u = this.users.get(m[1] === "@me" ? this.botId : m[1]!);
      return u ? json(200, u) : notFound("Unknown User", 10013);
    }

    // Aplicativo: emojis e comandos.
    m = /^\/applications\/(\d+)\/emojis$/.exec(path);
    if (m) {
      if (method === "GET") return json(200, { items: [] });
      if (method === "POST") return json(201, { id: snowflake(), name: body.name, roles: [], require_colons: true, managed: false, animated: false, available: true });
    }
    m = /^\/applications\/(\d+)\/guilds\/(\d+)\/commands$/.exec(path) ?? /^\/applications\/(\d+)\/commands$/.exec(path);
    if (m) {
      if (method === "GET") return json(200, this.registeredCommands);
      if (method === "PUT") {
        this.registeredCommands.splice(0, this.registeredCommands.length, ...(body as unknown as Json[]).map((c) => ({ ...c, id: snowflake(), application_id: this.botId, version: "1" })));
        return json(200, this.registeredCommands);
      }
    }
    if (path === "/applications/@me" && method === "GET") return json(200, { id: this.botId, name: "Kex", flags: 0, bot_public: false, bot_require_code_grant: false, verify_key: "x", description: "", icon: null });
    if (path === "/applications/@me" && method === "PATCH") return json(200, { id: this.botId, name: "Kex", flags: 0, ...body });

    return null;
  }

  // -------------------------------------------------------------------
  // Interações (o que o Discord manda quando alguém usa o bot)
  // -------------------------------------------------------------------

  interactionBase(userId: string, channelId: string | null, token: string): Json {
    const dmChannel = channelId ? this.channels.get(channelId) : undefined;
    const inDm = Boolean(dmChannel?.recipients);
    const rec: InteractionRecord & { channelId: string } = { token, userId, callbacks: [], messages: [], channelId: channelId ?? "" };
    this.interactions.set(token, rec);
    const member = this.members.get(userId);
    return {
      id: snowflake(),
      application_id: this.botId,
      token,
      version: 1,
      locale: "pt-BR",
      app_permissions: ALL_PERMISSIONS.toString(),
      entitlements: [],
      authorizing_integration_owners: { 0: this.guildId },
      context: inDm ? 1 : 0,
      attachment_size_limit: 10 * 1024 * 1024,
      ...(inDm
        ? { user: this.users.get(userId), channel: dmChannel, channel_id: channelId }
        : {
            guild_id: this.guildId,
            guild_locale: "pt-BR",
            guild: { id: this.guildId, locale: "pt-BR", features: [] },
            channel_id: channelId,
            channel: channelId ? this.channels.get(channelId) : undefined,
            member: { ...member, permissions: this.memberPermissions(userId).toString(), user: this.users.get(userId) },
          }),
    };
  }

  dmChannelOf(userId: string): string {
    let id = this.dmChannels.get(userId);
    if (!id) {
      id = snowflake();
      this.dmChannels.set(userId, id);
      this.channels.set(id, { id, type: ChannelType.DM, recipients: [this.users.get(userId)], last_message_id: null, flags: 0 });
    }
    return id;
  }
}
