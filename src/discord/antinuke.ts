// Proteção contra "nuke" (Nyx): se alguém (ou um bot invadido) começar a apagar canais
// e cargos ou a banir/expulsar em massa, a Nyx tira os cargos dele (ou expulsa o bot),
// avisa a equipe e oferece restaurar o que sumiu a partir da cópia de segurança.
import {
  AuditLogEvent,
  ChannelType,
  Events,
  OverwriteType,
  PermissionFlagsBits,
  type Client,
  type Guild,
  type GuildAuditLogsEntry,
  type GuildChannelCreateOptions,
} from "discord.js";
import { env } from "../config/env.js";
import { logger } from "../lib/logger.js";
import { audit } from "../modules/audit/audit.service.js";
import { AuditType } from "../modules/audit/audit.types.js";
import {
  getServerBackup,
  latestBackupAt,
  listServerBackups,
  missingFromServer,
  saveServerBackup,
  type ChannelSnapshot,
  type ServerSnapshot,
} from "../modules/security/backup.service.js";
import { SETTING_KEYS, type Settings } from "../modules/settings/settings.definitions.js";
import { prisma } from "../database/client.js";
import { clearSettingsCache, getSettings, updateSettings } from "../modules/settings/settings.service.js";
import { isLicensed } from "../modules/licenses/license-guard.js";
import { gatewayAccess } from "./client.js";
import { sendDm, sendToStaffChannel } from "./notify.js";
import { nukeAlertView } from "./ui/backup.ui.js";

/** Ações que, em sequência rápida, indicam alguém destruindo o servidor. */
const DESTRUCTIVE = new Set<AuditLogEvent>([
  AuditLogEvent.ChannelDelete,
  AuditLogEvent.RoleDelete,
  AuditLogEvent.MemberBanAdd,
  AuditLogEvent.MemberKick,
  AuditLogEvent.MemberPrune,
  AuditLogEvent.WebhookDelete,
]);
const WINDOW_MS = 60_000;

const recent = new Map<string, number[]>();
const handled = new Map<string, number>();

/** Guarda o ID deste bot na lista da Kernyx: o Kex apaga canais de carrinho e não é ataque. */
// O Kex e a Nyx ligam juntos (processos diferentes): a inclusão é feita direto no banco, numa única
// gravação, para um não apagar o ID do outro (senão a Nyx poderia tratar o Kex como atacante).
export async function rememberKernyxBot(botId: string): Promise<void> {
  const { kernyxBotIds } = await getSettings();
  if (kernyxBotIds.includes(botId)) return;
  await prisma.$executeRaw`
    INSERT INTO settings (key, value, updated_by, updated_at)
    VALUES ('kernyxBotIds', jsonb_build_array(${botId}::text), 'system', now())
    ON CONFLICT (key) DO UPDATE SET
      value = CASE WHEN settings.value @> jsonb_build_array(${botId}::text) THEN settings.value
                   ELSE settings.value || jsonb_build_array(${botId}::text) END,
      updated_by = 'system',
      updated_at = now()`;
  clearSettingsCache();
}

async function onAuditEntry(entry: GuildAuditLogsEntry, guild: Guild): Promise<void> {
  if (guild.id !== env.DISCORD_GUILD_ID || !DESTRUCTIVE.has(entry.action) || !entry.executorId) return;
  const executorId = entry.executorId;
  const settings = await getSettings();
  if (!settings.antinukeEnabled || !(await isLicensed("nyx"))) return;
  if (executorId === guild.client.user.id || executorId === guild.ownerId || settings.kernyxBotIds.includes(executorId)) return;

  const now = Date.now();
  const list = (recent.get(executorId) ?? []).filter((t) => now - t < WINDOW_MS);
  list.push(now);
  recent.set(executorId, list);
  if (list.length < settings.antinukeLimit) return;
  if (now - (handled.get(executorId) ?? 0) < 5 * 60_000) return; // já contido
  handled.set(executorId, now);
  await contain(guild, executorId, list.length);
}

/** Tira o poder de quem está atacando e avisa a equipe e o dono. */
async function contain(guild: Guild, executorId: string, count: number): Promise<void> {
  const me = guild.members.me;
  const member = await guild.members.fetch(executorId).catch(() => null);
  let result = "não consegui agir: o cargo dele está acima do da Nyx";
  if (member && me) {
    if (member.user.bot && member.kickable) {
      await member.kick("Proteção contra nuke: apagando o servidor");
      result = "o bot foi expulso";
    } else {
      const removable = member.roles.cache.filter((r) => r.id !== guild.id && !r.managed && r.position < me.roles.highest.position);
      if (removable.size > 0) {
        await member.roles.remove(removable, "Proteção contra nuke: apagando o servidor").catch(() => undefined);
        result = `${removable.size} cargo(s) tirado(s)`;
      }
      if (member.moderatable) {
        await member.timeout(24 * 60 * 60_000, "Proteção contra nuke").catch(() => undefined);
        result += " e castigo de 24h";
      }
    }
  }

  const backups = await listServerBackups();
  await audit({
    type: AuditType.NukeBlocked,
    actorId: "system",
    targetType: "user",
    targetId: executorId,
    summary: `Proteção contra nuke: <@${executorId}> fez ${count} ações destrutivas em 1 minuto. Resultado: ${result}.`,
  });
  const alert = { executorId, count, result, latestBackupId: backups[0]?.id ?? null, latestBackupAt: backups[0]?.createdAt ?? null };
  const staffMessage = await sendToStaffChannel(guild.client, nukeAlertView(alert), { ping: true });
  // No privado, o botão do bot não funciona: o dono recebe o link para o alerta no servidor.
  await sendDm(guild.client, guild.ownerId, nukeAlertView({ ...alert, dm: { staffAlertUrl: staffMessage?.url ?? null } }));
}

export function registerAntiNuke(client: Client): void {
  client.on(Events.GuildAuditLogEntryCreate, (entry, guild) => {
    onAuditEntry(entry, guild).catch((err: unknown) => logger.warn({ err }, "Falha na proteção contra nuke."));
  });
}

// ---------------------------------------------------------------------
// Cópia de segurança
// ---------------------------------------------------------------------

async function takeServerSnapshot(guild: Guild): Promise<ServerSnapshot> {
  await guild.roles.fetch();
  await guild.channels.fetch();
  const roles = guild.roles.cache
    .filter((r) => r.id !== guild.id && !r.managed)
    .map((r) => ({
      id: r.id,
      name: r.name,
      color: r.color,
      hoist: r.hoist,
      mentionable: r.mentionable,
      permissions: r.permissions.bitfield.toString(),
      position: r.position,
    }));
  // Canais de carrinho, de pedido e de ticket abrem e fecham sozinhos: não entram na cópia
  // (senão a restauração recriaria canais de compras e atendimentos já encerrados).
  const { cartCategoryId, orderCategoryId, ticketCategoryId } = await getSettings();
  const temporaryParents = new Set([cartCategoryId, orderCategoryId, ticketCategoryId].filter((id): id is string => Boolean(id)));
  const channels: ChannelSnapshot[] = [];
  for (const c of guild.channels.cache.values()) {
    if (c.isThread() || (c.parentId && temporaryParents.has(c.parentId))) continue;
    channels.push({
      id: c.id,
      name: c.name,
      type: c.type,
      parentId: c.parentId,
      position: c.position,
      topic: "topic" in c ? (c.topic ?? null) : null,
      nsfw: "nsfw" in c ? c.nsfw : false,
      rateLimitPerUser: "rateLimitPerUser" in c ? (c.rateLimitPerUser ?? 0) : 0,
      bitrate: "bitrate" in c ? c.bitrate : null,
      userLimit: "userLimit" in c ? c.userLimit : null,
      overwrites: c.permissionOverwrites.cache.map((o) => ({
        id: o.id,
        type: o.type,
        allow: o.allow.bitfield.toString(),
        deny: o.deny.bitfield.toString(),
      })),
    });
  }
  const members: Record<string, string[]> = {};
  if (gatewayAccess().members) {
    const all = await guild.members.fetch().catch(() => null);
    if (all) {
      for (const role of guild.roles.cache.values()) {
        if (role.id === guild.id || role.managed) continue;
        const ids = role.members.map((m) => m.id);
        if (ids.length > 0) members[role.id] = ids;
      }
    }
  }
  return { guildName: guild.name, roles, channels, members };
}

export async function createServerBackup(guild: Guild, createdBy: string): Promise<{ id: string; roles: number; channels: number }> {
  const snapshot = await takeServerSnapshot(guild);
  const saved = await saveServerBackup(snapshot, createdBy);
  return { id: saved.id, roles: snapshot.roles.length, channels: snapshot.channels.length };
}

/** Cópia automática uma vez por dia. */
export async function dailyServerBackup(client: Client): Promise<void> {
  const last = await latestBackupAt();
  if (last && Date.now() - last.getTime() < 24 * 60 * 60_000) return;
  const guild = await client.guilds.fetch(env.DISCORD_GUILD_ID).catch(() => null);
  if (guild) await createServerBackup(guild, "system");
}

/** O que a cópia recriaria hoje (para mostrar antes de restaurar). */
export async function restorePreview(guild: Guild, backupId: string) {
  const backup = await getServerBackup(backupId);
  if (!backup) return null;
  await guild.roles.fetch();
  await guild.channels.fetch();
  const missing = missingFromServer(backup.snapshot, {
    roleIds: new Set(guild.roles.cache.keys()),
    channelIds: new Set(guild.channels.cache.keys()),
  });
  return { backup, missing };
}

/**
 * Recria os cargos e canais que sumiram (só o que falta: nada é apagado ou alterado),
 * devolve os cargos recriados a quem tinha e atualiza as configurações que apontavam
 * para os canais e cargos antigos.
 */
export async function restoreFromBackup(
  guild: Guild,
  backupId: string,
  actorId: string,
): Promise<{ roles: number; channels: number; memberRoles: number; failed: string[] }> {
  const preview = await restorePreview(guild, backupId);
  if (!preview) throw new Error("Cópia não encontrada.");
  const { backup, missing } = preview;
  const idMap = new Map<string, string>();
  const failed: string[] = [];
  const reason = `Restauração da cópia de segurança por ${actorId === "system" ? "Nyx" : actorId}`;

  for (const role of missing.roles) {
    try {
      const created = await guild.roles.create({
        name: role.name,
        color: role.color,
        hoist: role.hoist,
        mentionable: role.mentionable,
        permissions: BigInt(role.permissions),
        reason,
      });
      idMap.set(role.id, created.id);
    } catch (err) {
      logger.warn({ err, role: role.name }, "Não consegui recriar o cargo.");
      failed.push(`cargo ${role.name}`);
    }
  }
  // Ordem dos cargos recriados (o mais alto da cópia fica mais alto), abaixo do cargo da Nyx.
  const top = (guild.members.me?.roles.highest.position ?? 1) - 1;
  const positions = missing.roles
    .filter((r) => idMap.has(r.id))
    .map((r) => ({ role: idMap.get(r.id)!, position: Math.min(r.position, top) }));
  if (positions.length > 0) await guild.roles.setPositions(positions).catch(() => undefined);

  const resolveId = (id: string) => idMap.get(id) ?? id;
  for (const channel of missing.channels) {
    const parent = channel.parentId ? resolveId(channel.parentId) : null;
    const options: GuildChannelCreateOptions = {
      name: channel.name,
      type: channel.type as GuildChannelCreateOptions["type"],
      parent: parent && guild.channels.cache.has(parent) ? parent : undefined,
      position: channel.position,
      reason,
      permissionOverwrites: channel.overwrites
        .map((o) => ({
          id: resolveId(o.id),
          type: o.type === 1 ? OverwriteType.Member : OverwriteType.Role,
          allow: BigInt(o.allow),
          deny: BigInt(o.deny),
        }))
        .filter((o) => o.type === OverwriteType.Member || o.id === guild.id || guild.roles.cache.has(o.id)),
    };
    if (channel.type === ChannelType.GuildText || channel.type === ChannelType.GuildAnnouncement || channel.type === ChannelType.GuildForum) {
      if (channel.topic) options.topic = channel.topic;
      options.nsfw = channel.nsfw;
      if (channel.rateLimitPerUser) options.rateLimitPerUser = channel.rateLimitPerUser;
    }
    if ((channel.type === ChannelType.GuildVoice || channel.type === ChannelType.GuildStageVoice) && channel.bitrate) {
      options.bitrate = Math.min(channel.bitrate, guild.maximumBitrate);
      if (channel.userLimit) options.userLimit = channel.userLimit;
    }
    try {
      const created = await guild.channels.create(options);
      idMap.set(channel.id, created.id);
    } catch (err) {
      logger.warn({ err, channel: channel.name }, "Não consegui recriar o canal.");
      failed.push(`canal ${channel.name}`);
    }
  }

  // Devolve os cargos recriados a quem tinha.
  let memberRoles = 0;
  for (const [oldId, members] of Object.entries(backup.snapshot.members)) {
    const newId = idMap.get(oldId);
    if (!newId) continue;
    for (const memberId of members) {
      const member = await guild.members.fetch(memberId).catch(() => null);
      if (!member) continue;
      await member.roles
        .add(newId, reason)
        .then(() => memberRoles++)
        .catch(() => undefined);
    }
  }

  // Configurações que apontavam para canais/cargos recriados passam a usar os novos.
  const settings = await getSettings();
  const changes: Partial<Record<keyof Settings, unknown>> = {};
  for (const key of SETTING_KEYS) {
    const value = settings[key];
    if (typeof value === "string" && idMap.has(value)) changes[key] = idMap.get(value);
  }
  if (Object.keys(changes).length > 0) await updateSettings(changes as Partial<Settings>, actorId);

  await audit({
    type: AuditType.BackupRestored,
    actorId,
    targetType: "backup",
    targetId: backupId,
    summary: `Cópia de segurança restaurada: ${idMap.size} item(ns) recriado(s), ${memberRoles} cargo(s) devolvido(s)${failed.length ? `, ${failed.length} falha(s)` : ""}.`,
  });
  return {
    roles: missing.roles.filter((r) => idMap.has(r.id)).length,
    channels: missing.channels.filter((c) => idMap.has(c.id)).length,
    memberRoles,
    failed,
  };
}

/** Permissões que a proteção precisa (para avisar no comando). */
export function antinukePermissionProblems(guild: Guild): string[] {
  const me = guild.members.me;
  if (!me) return [];
  const needs: [bigint, string][] = [
    [PermissionFlagsBits.ViewAuditLog, "Ver registro de auditoria"],
    [PermissionFlagsBits.ManageRoles, "Gerenciar cargos"],
    [PermissionFlagsBits.ManageChannels, "Gerenciar canais"],
    [PermissionFlagsBits.KickMembers, "Expulsar membros"],
    [PermissionFlagsBits.ModerateMembers, "Castigar membros"],
  ];
  return needs.filter(([flag]) => !me.permissions.has(flag)).map(([, label]) => label);
}
