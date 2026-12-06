// Módulo de segurança no Discord: painel de verificação, cargo de verificado,
// trancamento contra ataques e conferência da configuração.
import {
  ChannelType,
  DiscordAPIError,
  MessageFlags,
  PermissionFlagsBits,
  RESTJSONErrorCodes,
  type Client,
  type Guild,
  type GuildMember,
} from "discord.js";
import { prisma } from "../database/client.js";
import { BusinessRuleError } from "../lib/errors.js";
import { logger } from "../lib/logger.js";
import { audit } from "../modules/audit/audit.service.js";
import { AuditType } from "../modules/audit/audit.types.js";
import {
  isLocked,
  MANUAL_LOCK_UNTIL,
  RAID_LOCK_MINUTES,
  recordVerification,
} from "../modules/security/verification.service.js";
import type { Settings } from "../modules/settings/settings.definitions.js";
import { getSettings, updateSettings } from "../modules/settings/settings.service.js";
import { specialPermissionHint } from "./kernyx-link.js";
import { DISCORD_UNAVAILABLE_MESSAGE, fetchUnlessGone } from "./discord-errors.js";
import { BANNER_FILE, bannerAttachment } from "./branding.js";
import { latestBackupAt } from "../modules/security/backup.service.js";
import { discordTime } from "../utils/text.js";
import { gatewayAccess } from "./client.js";
import { automodPermissionProblems } from "./moderation.js";
import { sendToStaffChannel } from "./notify.js";
import { announceVerified } from "./welcome.js";
import { viewPayload } from "./respond.js";
import { getWritableChannel } from "./store-panel.js";
import type { View } from "./types.js";
import { raidAlertView, securityStatusView, verifyPanelView } from "./ui/security.ui.js";
import { hexToColor } from "./ui/theme.js";

export async function verifyPanelScreen(guildName: string): Promise<View> {
  const settings = await getSettings();
  const locked = isLocked(settings.verifyLockedUntil);
  const banner = bannerAttachment({
    label: "Verificação",
    title: guildName,
    subtitle: "Confirma que você é gente de verdade pra entrar.",
    footer: "Leva uns 10 segundos",
    accent: settings.storeColor,
  });
  const view = verifyPanelView({
    color: hexToColor(settings.storeColor),
    minAccountDays: settings.verifyMinAccountDays,
    locked,
    lockedUntil: locked && settings.verifyLockedUntil ? new Date(settings.verifyLockedUntil) : null,
    bannerUrl: `attachment://${BANNER_FILE}`,
  });
  return { ...view, files: [banner] };
}

/** Publica (ou atualiza) o painel de verificação no canal configurado. */
export async function publishVerifyPanel(client: Client, actorId: string): Promise<{ url: string; created: boolean }> {
  const settings = await getSettings();
  if (!settings.verifyChannelId) {
    throw new BusinessRuleError("Configure primeiro o canal: /seguranca configurar canal:#verificacao cargo:@Verificado.");
  }
  const channel = await getWritableChannel(client, settings.verifyChannelId);
  const view = await verifyPanelScreen(channel.guild.name);

  if (settings.verifyPanelMessageId) {
    // Só publica outro se o antigo não existe mais; se o Discord falhou agora, avisa em vez de duplicar.
    const existing = await fetchUnlessGone(channel.messages.fetch(settings.verifyPanelMessageId)).catch((err: unknown) => {
      logger.warn({ err }, "O Discord não respondeu ao buscar o painel publicado.");
      throw new BusinessRuleError(DISCORD_UNAVAILABLE_MESSAGE);
    });
    if (existing && existing.author.id === client.user?.id) {
      await existing.edit(viewPayload(view));
      return { url: existing.url, created: false };
    }
  }
  const message = await channel.send({ components: view.components, files: view.files ?? [], flags: MessageFlags.IsComponentsV2 });
  await updateSettings({ verifyPanelMessageId: message.id }, actorId);
  return { url: message.url, created: true };
}

/** Atualiza o painel já publicado (não lança erro). */
export async function refreshVerifyPanel(client: Client): Promise<void> {
  try {
    const settings = await getSettings();
    if (!settings.verifyChannelId || !settings.verifyPanelMessageId) return;
    const channel = await getWritableChannel(client, settings.verifyChannelId);
    await channel.messages.edit(settings.verifyPanelMessageId, viewPayload(await verifyPanelScreen(channel.guild.name)));
  } catch (err) {
    logger.warn({ err }, "Não foi possível atualizar o painel de verificação.");
  }
}

export async function lockVerification(client: Client, actorId: string, minutes: number | null): Promise<Date> {
  const until = minutes ? new Date(Date.now() + minutes * 60_000) : new Date(MANUAL_LOCK_UNTIL);
  await updateSettings({ verifyLockedUntil: until.toISOString() }, actorId);
  await audit({
    type: AuditType.VerifyLocked,
    actorId,
    targetType: "security",
    targetId: "verify",
    summary: minutes ? `Verificação trancada por ${minutes} minutos.` : "Verificação trancada até ser destrancada.",
  });
  await refreshVerifyPanel(client);
  return until;
}

export async function unlockVerification(client: Client, actorId: string): Promise<void> {
  await updateSettings({ verifyLockedUntil: null }, actorId);
  await audit({
    type: AuditType.VerifyUnlocked,
    actorId,
    targetType: "security",
    targetId: "verify",
    summary: actorId === "system" ? "Verificação reaberta automaticamente." : "Verificação reaberta.",
  });
  await refreshVerifyPanel(client);
}

/**
 * O que impede o bot de dar o cargo de verificado (ou null se está tudo certo).
 * Conferido antes do captcha, para ninguém resolver o código à toa.
 */
export function verificationSetupProblem(guild: Guild, roleId: string): string | null {
  const me = guild.members.me;
  if (!me) return null;
  if (!me.permissions.has(PermissionFlagsBits.ManageRoles)) {
    return "o bot não tem a permissão **Gerenciar cargos** (Configurações do servidor → Cargos → cargo do bot)";
  }
  const role = guild.roles.cache.get(roleId);
  if (!role) return "o cargo de verificado foi apagado (escolha outro com /seguranca configurar)";
  if (me.roles.highest.position <= role.position) {
    return `o cargo do bot precisa ficar **acima** de ${role.toString()} na lista de cargos`;
  }
  return null;
}

let lastSetupAlert = 0;

/** Avisa a equipe sobre a configuração errada (no máximo uma vez a cada 10 minutos). */
export async function reportSetupProblem(problem: string): Promise<void> {
  if (Date.now() - lastSetupAlert < 10 * 60_000) return;
  lastSetupAlert = Date.now();
  await audit({
    type: AuditType.Error,
    actorId: "system",
    targetType: "security",
    targetId: "verify",
    summary: `A verificação não consegue dar o cargo aos membros: ${problem}. Confira com /seguranca ver.`,
  });
}

/** O Discord responde 50013 ou 50001 quando falta permissão para dar o cargo. */
const PERMISSION_ERRORS = new Set<number | string>([RESTJSONErrorCodes.MissingPermissions, RESTJSONErrorCodes.MissingAccess]);

/** Dá o cargo de verificado. Explica o que fazer se faltar permissão. */
export async function grantVerifiedRole(member: GuildMember, roleId: string): Promise<void> {
  try {
    await member.roles.add(roleId, "Verificação (captcha) concluída");
  } catch (err) {
    if (err instanceof DiscordAPIError && PERMISSION_ERRORS.has(err.code)) {
      await reportSetupProblem(
        verificationSetupProblem(member.guild, roleId) ?? "o Discord recusou dar o cargo (confira a permissão Gerenciar cargos)",
      );
      throw new BusinessRuleError("A verificação está com um problema de configuração. A equipe já foi avisada; tente de novo mais tarde.");
    }
    throw err;
  }
}

/** Registra a verificação e tranca tudo se parecer um ataque. */
export async function afterVerification(client: Client, member: GuildMember): Promise<void> {
  const settings = await getSettings();
  await audit({
    type: AuditType.VerifyPassed,
    actorId: member.id,
    targetType: "user",
    targetId: member.id,
    summary: `${member.user.username} se verificou.`,
  });
  if (recordVerification(settings.verifyRaidLimit) && !isLocked(settings.verifyLockedUntil)) {
    await lockVerification(client, "system", RAID_LOCK_MINUTES);
    await sendToStaffChannel(client, raidAlertView(settings.verifyRaidLimit + 1, RAID_LOCK_MINUTES), { ping: true });
  }
  await announceVerified(member);
}

/** Reabre a verificação quando o trancamento automático vence. */
export async function reopenExpiredLock(client: Client): Promise<void> {
  const { verifyLockedUntil } = await getSettings();
  if (verifyLockedUntil && !isLocked(verifyLockedUntil)) await unlockVerification(client, "system");
}

// ---------------------------------------------------------------------
// Conferência da configuração e números
// ---------------------------------------------------------------------

async function countEvents(type: string, sinceMs: number): Promise<number> {
  return prisma.auditLog.count({ where: { type, createdAt: { gte: new Date(Date.now() - sinceMs) } } });
}

/** Uma linha com o que o anti-spam está fazendo. */
function automodSummary(settings: Settings): string {
  if (!settings.automodEnabled) return "desligado (/seguranca automod ligar:true)";
  const parts = [
    settings.automodLinks === "all" ? "bloqueia links" : settings.automodLinks === "invites" ? "bloqueia convites" : "links liberados",
    settings.automodScam && "golpes",
    settings.automodSpam && "flood",
    settings.automodMentionLimit > 0 && `${settings.automodMentionLimit}+ menções`,
    settings.automodTimeoutMinutes > 0 ? `castigo de ${settings.automodTimeoutMinutes} min` : "só apaga",
  ].filter(Boolean);
  const allowed = [
    ...settings.automodAllowedRoleIds.map((id) => `<@&${id}>`),
    ...settings.automodAllowedChannelIds.map((id) => `<#${id}>`),
  ];
  return `ligado · ${parts.join(" · ")}${allowed.length > 0 ? `\n-# Links liberados para: ${allowed.join(", ")}` : ""}`;
}

export async function securityStatusScreen(guild: Guild): Promise<View> {
  const settings = await getSettings();
  const me = guild.members.me;
  const checks: { ok: boolean; text: string }[] = [];

  const role = settings.verifiedRoleId ? await guild.roles.fetch(settings.verifiedRoleId).catch(() => null) : null;
  if (!settings.verifiedRoleId) checks.push({ ok: false, text: "Defina o cargo de verificado: /seguranca configurar cargo:@Verificado" });
  else if (!role) checks.push({ ok: false, text: "O cargo de verificado foi apagado. Escolha outro." });
  else {
    const canManage = me?.permissions.has(PermissionFlagsBits.ManageRoles) ?? false;
    checks.push({ ok: canManage, text: canManage ? "O bot pode gerenciar cargos." : "Dê ao bot a permissão **Gerenciar cargos**." });
    const above = me ? me.roles.highest.position > role.position : false;
    checks.push({
      ok: above,
      text: above ? `O cargo do bot está acima de ${role.toString()}.` : `Arraste o cargo do bot para **acima** de ${role.toString()} (Configurações → Cargos).`,
    });
  }

  if (settings.verifyChannelId) {
    const channel = await guild.channels.fetch(settings.verifyChannelId).catch(() => null);
    const everyoneSees = channel?.permissionsFor(guild.roles.everyone)?.has(PermissionFlagsBits.ViewChannel) ?? false;
    checks.push({
      ok: everyoneSees,
      text: everyoneSees ? "Quem acabou de entrar consegue ver o canal de verificação." : "Libere o canal de verificação para o @everyone ver.",
    });
  } else {
    checks.push({ ok: false, text: "Defina o canal de verificação: /seguranca configurar canal:#verificacao" });
  }

  // As boas-vindas ficam para todos: só o canal de verificação some para quem se verificou.
  if (settings.welcomeChannelId && role) {
    const welcome = await guild.channels.fetch(settings.welcomeChannelId).catch(() => null);
    const verifiedSees = welcome && !welcome.isThread() ? (welcome.permissionsFor(role)?.has(PermissionFlagsBits.ViewChannel) ?? false) : true;
    checks.push({
      ok: verifiedSees,
      text: verifiedSees
        ? "Quem se verificou continua vendo o canal de boas-vindas."
        : `O canal de boas-vindas some para quem se verifica. Rode **/seguranca instalar** (a Nyx corrige) ou tire o "Ver canal" negado ao ${role.toString()} no canal e na categoria dele.`,
    });
  }

  // Canais que quem não se verificou ainda consegue ver (deveriam ficar escondidos).
  // A entrada fica aberta de propósito: verificação, boas-vindas e o que estiver na mesma categoria (ex.: #regras).
  const entryCategoryId = settings.verifyChannelId ? (guild.channels.cache.get(settings.verifyChannelId)?.parentId ?? null) : null;
  const open = guild.channels.cache.filter(
    (c) =>
      (c.type === ChannelType.GuildText || c.type === ChannelType.GuildAnnouncement || c.type === ChannelType.GuildVoice) &&
      c.id !== settings.verifyChannelId &&
      c.id !== settings.welcomeChannelId &&
      (entryCategoryId === null || c.parentId !== entryCategoryId) &&
      (c.permissionsFor(guild.roles.everyone)?.has(PermissionFlagsBits.ViewChannel) ?? false),
  );
  checks.push({
    ok: open.size === 0,
    text:
      open.size === 0
        ? "Os outros canais só aparecem para quem se verificou."
        : `${open.size} canal(is) ainda aparece(m) para quem não se verificou (ex.: ${open.first()?.toString()}). Tire o "Ver canal" do @everyone e libere para o cargo de verificado.`,
  });

  // Permissões especiais do Developer Portal (sem elas, parte da proteção fica desligada).
  const access = gatewayAccess();
  if (settings.automodEnabled) {
    const missing = automodPermissionProblems(me ?? null);
    checks.push({
      ok: access.messageContent && missing.length === 0,
      text: !access.messageContent
        ? `O anti-spam não lê as mensagens: ${specialPermissionHint("Message Content Intent")}.`
        : missing.length > 0
          ? `O anti-spam precisa das permissões: ${missing.join(", ")}.`
          : "O anti-spam consegue apagar mensagens e dar castigo.",
    });
  }
  if (settings.welcomeChannelId || !access.members) {
    checks.push({
      ok: access.members,
      text: access.members
        ? "A Nyx vê quem entra e sai (boas-vindas funcionando)."
        : `As boas-vindas não funcionam: ${specialPermissionHint("Server Members Intent")}.`,
    });
  }

  const lastBackup = await latestBackupAt();
  const day = 86_400_000;
  return securityStatusView({
    color: hexToColor(settings.storeColor),
    verifyChannelId: settings.verifyChannelId,
    verifiedRoleId: settings.verifiedRoleId,
    panelPublished: Boolean(settings.verifyPanelMessageId),
    minAccountDays: settings.verifyMinAccountDays,
    raidLimit: settings.verifyRaidLimit,
    lockedUntil: settings.verifyLockedUntil ? new Date(settings.verifyLockedUntil) : null,
    welcomeChannelId: settings.welcomeChannelId,
    welcomeGeneralChannelId: settings.welcomeGeneralChannelId,
    automod: automodSummary(settings),
    serverLogChannelId: settings.serverLogChannelId,
    antinuke: settings.antinukeEnabled
      ? `ligada · age com ${settings.antinukeLimit} ações destrutivas em 1 min${lastBackup ? ` · última cópia ${discordTime(lastBackup, "R")}` : " · sem cópia ainda"}`
      : "desligada (/seguranca antinuke ligar:true)",
    checks,
    stats: {
      passed24h: await countEvents(AuditType.VerifyPassed, day),
      passed7d: await countEvents(AuditType.VerifyPassed, 7 * day),
      blocked7d: await countEvents(AuditType.VerifyBlocked, 7 * day),
      failed7d: await countEvents(AuditType.VerifyFailed, 7 * day),
    },
  });
}
