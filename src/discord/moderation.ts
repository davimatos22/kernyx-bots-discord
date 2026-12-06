// Moderação da Nyx: regras de quem pode punir quem, avisos com castigo automático
// e a moderação automática das mensagens (anti-link, anti-golpe, anti-flood).
// A moderação automática precisa da "Message Content Intent" ligada no Developer Portal.
import {
  Events,
  PermissionFlagsBits,
  type Client,
  type GuildMember,
  type GuildTextBasedChannel,
  type Message,
  type User,
} from "discord.js";
import { env } from "../config/env.js";
import { logger } from "../lib/logger.js";
import { audit } from "../modules/audit/audit.service.js";
import { AuditType } from "../modules/audit/audit.types.js";
import { countRecentWarnings, recordModAction, type ModActionType } from "../modules/moderation/moderation.service.js";
import { analyzeMessage, FloodTracker } from "../modules/security/automod.js";
import type { Settings } from "../modules/settings/settings.definitions.js";
import { getSettings } from "../modules/settings/settings.service.js";
import { isLicensed } from "../modules/licenses/license-guard.js";
import { gatewayAccess } from "./client.js";
import { sendDm, sendToStaffChannel } from "./notify.js";
import { automodChannelNotice, automodLogView, modDmView } from "./ui/moderation.ui.js";

export type ModerationKind = "timeout" | "kick" | "ban";

const NEEDS: Record<ModerationKind, [bigint, string]> = {
  timeout: [PermissionFlagsBits.ModerateMembers, "Castigar membros"],
  kick: [PermissionFlagsBits.KickMembers, "Expulsar membros"],
  ban: [PermissionFlagsBits.BanMembers, "Banir membros"],
};

/** O que impede `actor` de aplicar a ação em `target` (ou null se pode). */
export function moderationProblem(actor: GuildMember, target: GuildMember, kind: ModerationKind): string | null {
  const guild = target.guild;
  const me = guild.members.me;
  const [permission, label] = NEEDS[kind];
  if (target.id === actor.id) return "Você não pode fazer isso com você mesmo.";
  if (target.id === guild.ownerId) return "O dono do servidor não pode ser punido.";
  if (me && target.id === me.id) return "Não dá pra punir a própria Nyx.";
  if (actor.id !== guild.ownerId && target.roles.highest.position >= actor.roles.highest.position) {
    return `${target.toString()} tem um cargo igual ou acima do seu.`;
  }
  if (!me?.permissions.has(permission)) return `A Nyx precisa da permissão **${label}**.`;
  if (me.roles.highest.position <= target.roles.highest.position) {
    return `O cargo da Nyx precisa ficar acima do cargo mais alto de ${target.toString()}.`;
  }
  if (kind === "timeout" && target.permissions.has(PermissionFlagsBits.Administrator)) {
    return "O Discord não deixa colocar administradores de castigo.";
  }
  return null;
}

/** Registra a ação, avisa a pessoa por DM e deixa anotado no canal da equipe. */
export async function logModeration(
  client: Client,
  input: { target: User; moderatorId: string; type: ModActionType; reason: string | null; durationMinutes?: number | null; dm?: boolean },
): Promise<void> {
  const guild = await client.guilds.fetch(env.DISCORD_GUILD_ID).catch(() => null);
  if (input.dm && guild) {
    await sendDm(client, input.target.id, modDmView({ type: input.type, guildName: guild.name, reason: input.reason, durationMinutes: input.durationMinutes }));
  }
  await recordModAction({
    targetId: input.target.id,
    targetName: input.target.username,
    moderatorId: input.moderatorId,
    type: input.type,
    reason: input.reason,
    durationMinutes: input.durationMinutes,
  });
  const who = input.moderatorId === "system" ? "Nyx" : `<@${input.moderatorId}>`;
  const labels: Record<ModActionType, string> = {
    WARN: "deu um aviso para",
    TIMEOUT: `colocou de castigo${input.durationMinutes ? ` (${input.durationMinutes} min)` : ""}`,
    UNTIMEOUT: "tirou o castigo de",
    KICK: "expulsou",
    BAN: "baniu",
    UNBAN: "desbaniu",
    PURGE: "apagou mensagens de",
    AUTOMOD: "apagou uma mensagem de",
  };
  await audit({
    type: AuditType.ModerationAction,
    actorId: input.moderatorId,
    targetType: "user",
    targetId: input.target.id,
    summary: `${who} ${labels[input.type]} <@${input.target.id}> (${input.target.username})${input.reason ? `. Motivo: ${input.reason}` : "."}`,
  });
}

/**
 * Aviso: registra, manda por DM e, se a pessoa chegou ao limite de avisos
 * em 30 dias, coloca de castigo automaticamente. Retorna quantos avisos ela tem.
 */
export async function warnMember(
  client: Client,
  target: GuildMember,
  moderatorId: string,
  reason: string,
): Promise<{ warnings: number; autoTimeoutMinutes: number | null }> {
  await logModeration(client, { target: target.user, moderatorId, type: "WARN", reason, dm: true });
  const settings = await getSettings();
  const warnings = await countRecentWarnings(target.id);
  if (settings.modWarnLimit > 0 && warnings >= settings.modWarnLimit && target.moderatable) {
    const minutes = settings.modWarnTimeoutMinutes;
    await target.timeout(minutes * 60_000, `Chegou a ${warnings} avisos`);
    await logModeration(client, {
      target: target.user,
      moderatorId: "system",
      type: "TIMEOUT",
      reason: `Chegou a ${warnings} avisos em 30 dias`,
      durationMinutes: minutes,
      dm: true,
    });
    return { warnings, autoTimeoutMinutes: minutes };
  }
  return { warnings, autoTimeoutMinutes: null };
}

// ---------------------------------------------------------------------
// Moderação automática
// ---------------------------------------------------------------------

const flood = new FloodTracker();
const lastLog = new Map<string, number>();

/** Equipe e quem pode gerenciar mensagens nunca são moderados automaticamente. */
function isExempt(member: GuildMember, settings: Settings): boolean {
  if (member.permissions.has(PermissionFlagsBits.ManageMessages) || member.permissions.has(PermissionFlagsBits.Administrator)) {
    return true;
  }
  return [settings.adminRoleId, settings.supportRoleId].some((id) => id !== null && member.roles.cache.has(id));
}

/** Links liberados: cargo de parceiro ou canal de parcerias (inclusive tópicos dentro dele). */
function linksAllowed(message: Message<true>, member: GuildMember, settings: Settings): boolean {
  const channelIds = [message.channelId, message.channel.isThread() ? message.channel.parentId : null];
  if (channelIds.some((id) => id && settings.automodAllowedChannelIds.includes(id))) return true;
  return settings.automodAllowedRoleIds.some((id) => member.roles.cache.has(id));
}

/** Depois de um flood, apaga as outras mensagens da rajada. */
async function deleteBurst(channel: GuildTextBasedChannel, userId: string): Promise<void> {
  const recent = await channel.messages.fetch({ limit: 50 }).catch(() => null);
  if (!recent) return;
  const burst = recent.filter((m) => m.author.id === userId && Date.now() - m.createdTimestamp < 30_000);
  if (burst.size > 0 && "bulkDelete" in channel) await channel.bulkDelete(burst, true).catch(() => undefined);
}

async function checkMessage(message: Message): Promise<void> {
  if (!message.inGuild() || message.author.bot || message.webhookId || message.system) return;
  if (message.guildId !== env.DISCORD_GUILD_ID) return;
  const settings = await getSettings();
  if (!settings.automodEnabled || !(await isLicensed("nyx"))) return;
  const member = message.member ?? (await message.guild.members.fetch(message.author.id).catch(() => null));
  if (!member || isExempt(member, settings)) return;

  const verdict = analyzeMessage(message.content, message.mentions.users.size + message.mentions.roles.size, {
    links: linksAllowed(message, member, settings) ? "off" : settings.automodLinks,
    scam: settings.automodScam,
    mentionLimit: settings.automodMentionLimit,
  });
  const floodReason = !verdict && settings.automodSpam ? flood.hit(member.id, message.content) : null;
  if (!verdict && !floodReason) return;

  const kind = verdict?.kind ?? "flood";
  const reason = verdict?.reason ?? floodReason!;
  const excerpt = message.content;
  await message.delete().catch(() => undefined);
  if (kind === "flood") {
    flood.reset(member.id);
    await deleteBurst(message.channel, member.id);
  }

  const punish = kind === "scam" || kind === "flood" || kind === "mentions";
  const timeout = punish && settings.automodTimeoutMinutes > 0 && member.moderatable ? settings.automodTimeoutMinutes : 0;
  if (timeout > 0) await member.timeout(timeout * 60_000, `Moderação automática: ${reason}`).catch(() => undefined);

  const notice = await message.channel
    .send({ content: automodChannelNotice(member.id, kind), allowedMentions: { users: [member.id] } })
    .catch(() => null);
  if (notice) setTimeout(() => void notice.delete().catch(() => undefined), 8_000).unref();

  await recordModAction({
    targetId: member.id,
    targetName: member.user.username,
    moderatorId: "system",
    type: "AUTOMOD",
    reason: `${reason}${timeout > 0 ? ` · castigo de ${timeout} min` : ""}`,
    durationMinutes: timeout || null,
  });
  // Registro para a equipe: no máximo um a cada 30 segundos por membro (num ataque não vira spam).
  if (Date.now() - (lastLog.get(member.id) ?? 0) > 30_000) {
    lastLog.set(member.id, Date.now());
    await sendToStaffChannel(
      message.client,
      automodLogView({ userId: member.id, username: member.user.username, channelId: message.channelId, reason, excerpt, timeoutMinutes: timeout }),
    );
  }
}

export function registerAutomod(client: Client): void {
  if (!gatewayAccess().messageContent) return;
  setInterval(() => {
    flood.prune();
    for (const [id, at] of lastLog) if (Date.now() - at > 60_000) lastLog.delete(id);
  }, 60_000).unref();
  client.on(Events.MessageCreate, (message) => {
    checkMessage(message).catch((err: unknown) => logger.warn({ err }, "Falha na moderação automática."));
  });
}

/** Permissões que a Nyx precisa para a moderação automática (para avisar no comando). */
export function automodPermissionProblems(member: GuildMember | null): string[] {
  if (!member) return [];
  const missing: string[] = [];
  if (!member.permissions.has(PermissionFlagsBits.ManageMessages)) missing.push("Gerenciar mensagens (para apagar)");
  if (!member.permissions.has(PermissionFlagsBits.ModerateMembers)) missing.push("Castigar membros (para o castigo)");
  return missing;
}
