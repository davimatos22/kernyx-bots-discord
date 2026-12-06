// Tickets no Discord: cria o canal privado, salva a conversa, fecha e
// encerra tickets parados.
import {
  ChannelType,
  DiscordAPIError,
  MessageFlags,
  OverwriteType,
  PermissionFlagsBits,
  RESTJSONErrorCodes,
  SnowflakeUtil,
  type Client,
  type Guild,
  type GuildTextBasedChannel,
  type OverwriteResolvable,
} from "discord.js";
import { TICKET_DELETE_DELAY_SECONDS, TICKET_INACTIVITY_GRACE_HOURS } from "../config/constants.js";
import { env } from "../config/env.js";
import { BusinessRuleError } from "../lib/errors.js";
import { prisma } from "../database/client.js";
import { logger } from "../lib/logger.js";
import { audit } from "../modules/audit/audit.service.js";
import { AuditType } from "../modules/audit/audit.types.js";
import { getSettings } from "../modules/settings/settings.service.js";
import {
  attachTicketChannel,
  clearTicketChannel,
  clearTicketWarning,
  closeTicketRecord,
  createTicketRecord,
  discardTicket,
  findOpenTicketsForUser,
  formatTicketNumber,
  listClosedTicketChannels,
  listOpenTicketChannels,
  markTicketWarned,
  ticketReasonLabel,
  type TicketWithRefs,
} from "../modules/tickets/ticket.service.js";
import type { DiscordUserRef } from "../modules/users/user.service.js";
import { ACCESS_LOST_MESSAGE, DISCORD_UNAVAILABLE_MESSAGE, fetchUnlessGone, isAccessError } from "./discord-errors.js";
import { sendDm } from "./notify.js";
import { saveTicketTranscript } from "../modules/tickets/transcript.service.js";
import { buildChannelTranscript, timeFormat } from "./transcript.js";
import { hexToColor } from "./ui/theme.js";
import { ticketClosedView, ticketInactivityWarningView, ticketWelcomeView } from "./ui/ticket.ui.js";
import { text } from "./ui/v2.js";

export const MEMBER_PERMISSIONS = [
  PermissionFlagsBits.ViewChannel,
  PermissionFlagsBits.SendMessages,
  PermissionFlagsBits.ReadMessageHistory,
  PermissionFlagsBits.AttachFiles,
  PermissionFlagsBits.EmbedLinks,
];
export const STAFF_PERMISSIONS = [...MEMBER_PERMISSIONS, PermissionFlagsBits.ManageMessages];
export const BOT_PERMISSIONS = [...STAFF_PERMISSIONS, PermissionFlagsBits.ManageChannels];

export function channelUrl(channelId: string): string {
  return `https://discord.com/channels/${env.DISCORD_GUILD_ID}/${channelId}`;
}

function channelName(number: number, username: string): string {
  const clean = username
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 20);
  return `ticket-${String(number).padStart(4, "0")}${clean ? `-${clean}` : ""}`;
}

/** Ticket já aberto do cliente, se o canal ainda existir (senão, encerra o registro órfão). */
export async function findLiveTicket(guild: Guild, discordId: string): Promise<{ channelId: string } | null> {
  for (const ticket of await findOpenTicketsForUser(discordId)) {
    // Só encerra o registro se o canal não existe mais; se o Discord falhou agora, não abre outro ticket.
    const channel = ticket.channelId
      ? await fetchUnlessGone(guild.channels.fetch(ticket.channelId)).catch(async (err: unknown) => {
          logger.warn({ err, ticketId: ticket.id }, "O Discord não respondeu ao buscar o canal do ticket.");
          if (isAccessError(err)) {
            await reportLostAccess(`o canal do ticket ${formatTicketNumber(ticket.number)} (<#${ticket.channelId}>)`);
            throw new BusinessRuleError(ACCESS_LOST_MESSAGE);
          }
          throw new BusinessRuleError(DISCORD_UNAVAILABLE_MESSAGE);
        })
      : null;
    if (channel && ticket.channelId) return { channelId: ticket.channelId };
    await closeTicketRecord(ticket.id, "system");
  }
  return null;
}

/** Tempo mínimo entre fechar um ticket e abrir outro. */
const TICKET_REOPEN_COOLDOWN_MS = 3 * 60_000;

export async function openTicket(
  guild: Guild,
  customer: DiscordUserRef,
  input: { reason: string; description: string | null; orderId: string | null },
): Promise<{ ticket: TicketWithRefs; channelId: string }> {
  const settings = await getSettings();
  if (!settings.ticketCategoryId) {
    throw new BusinessRuleError("O suporte por ticket ainda não foi configurado. Avise a administração da loja.");
  }
  const me = guild.members.me;
  if (!me) throw new BusinessRuleError("Não consegui verificar minhas permissões no servidor.");

  // Abrir e fechar sem parar marcaria a equipe toda vez: depois de fechar, espera alguns minutos.
  const recent = await prisma.ticket.findFirst({
    where: { user: { discordId: customer.discordId }, status: "CLOSED", closedAt: { gt: new Date(Date.now() - TICKET_REOPEN_COOLDOWN_MS) } },
    select: { id: true },
  });
  if (recent) throw new BusinessRuleError("⏳ Você acabou de fechar um ticket. Espera uns minutos para abrir outro.");

  const ticket = await createTicketRecord(customer, input);

  const overwrites: OverwriteResolvable[] = [
    { id: guild.roles.everyone.id, deny: [PermissionFlagsBits.ViewChannel], type: OverwriteType.Role },
    { id: customer.discordId, allow: MEMBER_PERMISSIONS, type: OverwriteType.Member },
    { id: me.id, allow: BOT_PERMISSIONS, type: OverwriteType.Member },
  ];
  for (const roleId of new Set([settings.supportRoleId, settings.adminRoleId])) {
    if (roleId) overwrites.push({ id: roleId, allow: STAFF_PERMISSIONS, type: OverwriteType.Role });
  }

  let channel: GuildTextBasedChannel;
  try {
    channel = await guild.channels.create({
      name: channelName(ticket.number, customer.username),
      type: ChannelType.GuildText,
      parent: settings.ticketCategoryId,
      topic: `Ticket ${formatTicketNumber(ticket.number)} · ${customer.username} · ${ticketReasonLabel(ticket.reason)}`,
      permissionOverwrites: overwrites,
      reason: `Ticket ${formatTicketNumber(ticket.number)} aberto por ${customer.username}`,
    });
  } catch (err) {
    await discardTicket(ticket.id);
    logger.error({ err }, "Falha ao criar o canal do ticket.");
    throw new BusinessRuleError(
      "Não consegui criar o canal do ticket. Peça para a administração conferir se o bot tem a permissão \"Gerenciar canais\" na categoria dos tickets.",
    );
  }

  await attachTicketChannel(ticket.id, channel.id);
  const welcome = ticketWelcomeView(ticket, hexToColor(settings.storeColor));
  const mentions = [`<@${customer.discordId}>`, settings.supportRoleId ? `<@&${settings.supportRoleId}>` : null].filter(Boolean);
  await channel.send({
    components: [text(`🔔 ${mentions.join(" ")}`), ...welcome.components],
    flags: MessageFlags.IsComponentsV2,
    allowedMentions: { users: [customer.discordId], roles: settings.supportRoleId ? [settings.supportRoleId] : [] },
  });

  await audit({
    type: AuditType.TicketOpened,
    actorId: customer.discordId,
    targetType: "ticket",
    targetId: ticket.id,
    summary: `Ticket ${formatTicketNumber(ticket.number)} aberto por ${customer.username} — ${ticketReasonLabel(ticket.reason)}${
      ticket.order ? ` (pedido ${ticket.order.code})` : ""
    }. Canal: <#${channel.id}>`,
  });
  return { ticket, channelId: channel.id };
}

// ---------------------------------------------------------------------
// Fechamento e histórico
// ---------------------------------------------------------------------

/** Histórico do ticket em arquivo de texto. */
function buildTranscript(channel: GuildTextBasedChannel, ticket: TicketWithRefs) {
  const header = [
    `Ticket ${formatTicketNumber(ticket.number)} — ${ticketReasonLabel(ticket.reason)}`,
    `Cliente: ${ticket.user.username} (${ticket.user.discordId})`,
    ticket.order ? `Pedido: ${ticket.order.code}` : null,
    `Aberto em: ${timeFormat.format(ticket.createdAt)}`,
  ].filter((line): line is string => line !== null);
  return buildChannelTranscript(channel, header, `ticket-${String(ticket.number).padStart(4, "0")}.txt`);
}

/** Fecha o ticket: salva a conversa, avisa e apaga o canal depois de alguns segundos. */
export async function closeTicket(
  client: Client,
  ticketId: string,
  actorId: string,
  options: { reason?: string } = {},
): Promise<TicketWithRefs> {
  const ticket = await closeTicketRecord(ticketId, actorId);
  if (!ticket) throw new BusinessRuleError("Este ticket já foi fechado.");

  // Se o Discord falhar agora, fecha sem o histórico; a varredura apaga o canal depois.
  const channel = ticket.channelId ? await client.channels.fetch(ticket.channelId).catch(() => null) : null;
  const textChannel = channel && !channel.isDMBased() && channel.isTextBased() ? channel : null;

  let transcript: Awaited<ReturnType<typeof buildTranscript>> | null = null;
  if (textChannel) {
    try {
      transcript = await buildTranscript(textChannel, ticket);
    } catch (err) {
      logger.warn({ err }, "Não foi possível montar o histórico do ticket.");
    }
  }
  if (transcript) {
    // A equipe consulta no painel web por 90 dias; depois é apagada sozinha.
    await saveTicketTranscript(ticket.id, transcript.text, transcript.messages).catch((err: unknown) =>
      logger.warn({ err }, "Não foi possível guardar a conversa do ticket para o painel."),
    );
  }

  const info = {
    messages: transcript?.messages ?? 0,
    transcriptName: transcript?.name,
    reason: options.reason,
    customerWrote: transcript?.authorIds.includes(ticket.user.discordId) ?? false,
  };
  const { logChannelId } = await getSettings();
  if (logChannelId) {
    const logs = await client.channels.fetch(logChannelId).catch(() => null);
    if (logs?.isSendable()) {
      const view = ticketClosedView(ticket, { ...info, forCustomer: false });
      await logs
        .send({ components: view.components, files: transcript ? [transcript.file] : [], flags: MessageFlags.IsComponentsV2 })
        .catch((err: unknown) => logger.warn({ err }, "Não foi possível registrar o ticket fechado."));
    }
  }
  const dm = ticketClosedView(ticket, { ...info, forCustomer: true });
  await sendDm(client, ticket.user.discordId, { ...dm, files: transcript ? [transcript.file] : [] });

  await audit({
    type: AuditType.TicketClosed,
    actorId,
    targetType: "ticket",
    targetId: ticket.id,
    summary: `Ticket ${formatTicketNumber(ticket.number)} de ${ticket.user.username} fechado.`,
  });

  if (textChannel) {
    const who = actorId === "system" ? "automaticamente" : `por <@${actorId}>`;
    await textChannel
      .send({
        components: [text(`🔒 Ticket fechado ${who}. Este canal será apagado em ${TICKET_DELETE_DELAY_SECONDS} segundos.`)],
        flags: MessageFlags.IsComponentsV2,
        allowedMentions: { parse: [] },
      })
      .catch(() => undefined);
    // Se o bot reiniciar antes, a varredura (sweepClosedTicketChannels) apaga depois.
    setTimeout(() => {
      void deleteTicketChannel(client, { id: ticket.id, number: ticket.number, channelId: textChannel.id });
    }, TICKET_DELETE_DELAY_SECONDS * 1000).unref();
  }
  return ticket;
}

/** Apaga o canal de um ticket fechado. Retorna false se o Discord não deixou. */
export async function deleteTicketChannel(
  client: Client,
  ticket: { id: string; number: number; channelId: string },
): Promise<boolean> {
  try {
    const channel = await fetchUnlessGone(client.channels.fetch(ticket.channelId));
    if (channel && !channel.isDMBased()) await channel.delete(`Ticket ${formatTicketNumber(ticket.number)} fechado`);
    await clearTicketChannel(ticket.id);
    return true;
  } catch (err) {
    await reportDeleteFailure(err, `o canal do ticket ${formatTicketNumber(ticket.number)} (<#${ticket.channelId}>)`);
    return false;
  }
}

let lastDeleteAlert = 0;
/** Último aviso de acesso perdido de cada canal (um aviso por canal por hora). */
const accessAlerts = new Map<string, number>();

/**
 * Avisa a equipe (no máximo a cada hora) que o bot perdeu o acesso a um canal que ainda está em uso:
 * a pessoa não consegue comprar ou falar com a equipe até alguém devolver a permissão.
 */
export async function reportLostAccess(what: string): Promise<void> {
  const now = Date.now();
  if (now - (accessAlerts.get(what) ?? 0) < 60 * 60_000) return;
  if (accessAlerts.size > 500) accessAlerts.clear();
  accessAlerts.set(what, now);
  await audit({
    type: AuditType.Error,
    actorId: "system",
    targetType: "channel",
    targetId: "access",
    summary: `O bot perdeu o acesso a ${what}. Dê ao bot de volta as permissões "Ver canal" e "Gerenciar canais" nesse canal (ou na categoria).`,
  });
}

/** Avisa a equipe (no máximo a cada hora) que um canal fechado não pôde ser apagado. */
export async function reportDeleteFailure(err: unknown, what: string): Promise<void> {
  logger.warn({ err }, `Não foi possível apagar ${what}.`);
  const permission =
    err instanceof DiscordAPIError && (err.code === RESTJSONErrorCodes.MissingPermissions || err.code === RESTJSONErrorCodes.MissingAccess);
  if (!permission) return; // Discord instável: a varredura tenta de novo sozinha
  if (Date.now() - lastDeleteAlert < 60 * 60_000) return;
  lastDeleteAlert = Date.now();
  await audit({
    type: AuditType.Error,
    actorId: "system",
    targetType: "channel",
    targetId: "delete",
    summary: `Não consegui apagar ${what}. Dê ao bot a permissão "Gerenciar canais"; ele tenta de novo sozinho a cada 5 minutos.`,
  });
}

/** Apaga os canais de tickets já fechados que ficaram para trás. */
export async function sweepClosedTicketChannels(client: Client): Promise<void> {
  const before = new Date(Date.now() - TICKET_DELETE_DELAY_SECONDS * 1000);
  for (const ticket of await listClosedTicketChannels(before)) {
    if (!(await deleteTicketChannel(client, ticket))) break; // sem permissão: tenta na próxima rodada
  }
}

// ---------------------------------------------------------------------
// Tickets parados
// ---------------------------------------------------------------------

/**
 * Confere os tickets abertos: avisa quando ficam muitas horas sem mensagens e
 * fecha se ninguém responder depois do aviso.
 */
export async function checkInactiveTickets(client: Client): Promise<void> {
  const { ticketInactivityHours } = await getSettings();
  if (ticketInactivityHours <= 0) return;
  const now = Date.now();

  for (const ticket of await listOpenTicketChannels()) {
    try {
      // "force" busca o canal na API: o cache não sabe da última mensagem sem intents extras.
      const channel = await client.channels.fetch(ticket.channelId!, { force: true }).catch(() => null);
      if (!channel || channel.isDMBased() || !channel.isTextBased()) continue;

      const lastId = channel.lastMessageId;
      const lastActivity = lastId ? SnowflakeUtil.timestampFrom(lastId) : ticket.createdAt.getTime();

      if (ticket.inactivityWarnedAt) {
        if (lastId && lastId !== ticket.inactivityWarningId) {
          await clearTicketWarning(ticket.id); // alguém respondeu depois do aviso
        } else if (now - ticket.inactivityWarnedAt.getTime() >= TICKET_INACTIVITY_GRACE_HOURS * 3_600_000) {
          await closeTicket(client, ticket.id, "system", { reason: "sem resposta" });
        }
        continue;
      }

      if (now - lastActivity >= ticketInactivityHours * 3_600_000) {
        const warning = ticketInactivityWarningView(ticket, ticketInactivityHours, TICKET_INACTIVITY_GRACE_HOURS);
        const message = await channel.send({
          components: warning.components,
          flags: MessageFlags.IsComponentsV2,
          allowedMentions: { users: [ticket.user.discordId] },
        });
        await markTicketWarned(ticket.id, message.id);
      }
    } catch (err) {
      logger.warn({ err, ticketId: ticket.id }, "Falha ao conferir a inatividade do ticket.");
    }
  }
}
