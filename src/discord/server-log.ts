// Registro do servidor (Nyx): mensagens apagadas e editadas, entradas e saídas,
// mudanças de cargo e apelido, castigos e banimentos, no canal de registro.
// Mensagens precisam da "Message Content Intent"; membros, da "Server Members Intent".
import { AuditLogEvent, Events, type Client, type GuildMember, type PartialGuildMember } from "discord.js";
import { env } from "../config/env.js";
import { logger } from "../lib/logger.js";
import { getSettings } from "../modules/settings/settings.service.js";
import { isLicensed } from "../modules/licenses/license-guard.js";
import { gatewayAccess } from "./client.js";
import { sendToChannel } from "./notify.js";
import type { View } from "./types.js";
import {
  banLog,
  memberJoinedLog,
  memberLeftLog,
  memberUpdatedLog,
  messageDeletedLog,
  messageEditedLog,
  timeoutLog,
} from "./ui/server-log.ui.js";

async function post(client: Client, view: View): Promise<void> {
  const { serverLogChannelId } = await getSettings();
  if (serverLogChannelId && (await isLicensed("nyx"))) await sendToChannel(client, serverLogChannelId, view);
}

function safe(task: () => Promise<void>): void {
  task().catch((err: unknown) => logger.warn({ err }, "Falha no registro do servidor."));
}

const isHere = (guildId: string | null | undefined) => guildId === env.DISCORD_GUILD_ID;

function memberChanges(before: GuildMember | PartialGuildMember, after: GuildMember): View | null {
  if (before.partial) return null; // sem o "antes" não dá pra comparar
  const added = after.roles.cache.filter((r) => !before.roles.cache.has(r.id)).map((r) => r.id);
  const removed = before.roles.cache.filter((r) => !after.roles.cache.has(r.id)).map((r) => r.id);
  const nickname = before.nickname !== after.nickname ? { before: before.nickname, after: after.nickname } : undefined;
  if (added.length === 0 && removed.length === 0 && !nickname) return null;
  return memberUpdatedLog({ userId: after.id, added, removed, nickname });
}

export function registerServerLog(client: Client): void {
  const access = gatewayAccess();

  if (access.messageContent) {
    client.on(Events.MessageDelete, (message) => {
      if (!isHere(message.guildId) || message.partial || message.author.bot) return;
      safe(() =>
        post(
          client,
          messageDeletedLog({
            authorId: message.author.id,
            channelId: message.channelId,
            content: message.content,
            attachments: message.attachments.map((a) => a.name),
            sentAt: message.createdAt,
          }),
        ),
      );
    });
    client.on(Events.MessageUpdate, (before, after) => {
      if (!isHere(after.guildId) || before.partial || after.partial || after.author.bot) return;
      if (before.content === after.content) return; // só mudou a prévia de link
      safe(() =>
        post(
          client,
          messageEditedLog({ authorId: after.author.id, channelId: after.channelId, url: after.url, before: before.content, after: after.content }),
        ),
      );
    });
  }

  if (access.members) {
    client.on(Events.GuildMemberAdd, (member) => {
      if (!isHere(member.guild.id)) return;
      safe(() =>
        post(
          client,
          memberJoinedLog({ userId: member.id, username: member.user.username, createdAt: member.user.createdAt, memberCount: member.guild.memberCount }),
        ),
      );
    });
    client.on(Events.GuildMemberRemove, (member) => {
      if (!isHere(member.guild.id)) return;
      safe(() =>
        post(
          client,
          memberLeftLog({
            userId: member.id,
            username: member.user?.username ?? member.id,
            joinedAt: member.joinedAt,
            roles: member.roles.cache.filter((r) => r.id !== member.guild.id).map((r) => r.id),
          }),
        ),
      );
    });
    client.on(Events.GuildMemberUpdate, (before, after) => {
      if (!isHere(after.guild.id)) return;
      const changes = memberChanges(before, after);
      if (changes) safe(() => post(client, changes));
      if (!before.partial && before.communicationDisabledUntilTimestamp !== after.communicationDisabledUntilTimestamp) {
        safe(() => post(client, timeoutLog({ userId: after.id, until: after.communicationDisabledUntil })));
      }
    });
  }

  // Banimentos chegam pelo registro de auditoria (não precisa de permissão especial).
  client.on(Events.GuildAuditLogEntryCreate, (entry, guild) => {
    if (!isHere(guild.id)) return;
    if (entry.action !== AuditLogEvent.MemberBanAdd && entry.action !== AuditLogEvent.MemberBanRemove) return;
    const target = entry.target as { id: string; username?: string } | null;
    if (!target) return;
    safe(() =>
      post(
        client,
        banLog({
          userId: target.id,
          username: target.username ?? target.id,
          banned: entry.action === AuditLogEvent.MemberBanAdd,
          reason: entry.reason,
        }),
      ),
    );
  });
}
