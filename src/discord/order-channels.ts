// Canal do pedido: depois do "Confirmar e pagar", o PIX, o "Já paguei" e a entrega ficam num canal só
// daquele pedido (na categoria "Pedidos"; sem ela, na dos carrinhos). O canal de carrinho fica só para
// montar o carrinho, e a equipe vê separado quem só está olhando e quem está pagando.
// Fecha sozinho depois da entrega ou quando o pedido acaba (cancelado, vencido, recusado, reembolsado).
import {
  ChannelType,
  MessageFlags,
  OverwriteType,
  PermissionFlagsBits,
  type ButtonInteraction,
  type ChatInputCommandInteraction,
  type Client,
  type Guild,
  type GuildTextBasedChannel,
  type OverwriteResolvable,
} from "discord.js";
import {
  CART_CHANNEL_CLOSE_AFTER_DELIVERY_MINUTES,
  ORDER_CHANNEL_CLOSE_AFTER_FINISHED_MINUTES,
  TICKET_DELETE_DELAY_SECONDS,
} from "../config/constants.js";
import type { OrderStatus } from "../generated/prisma/client.js";
import { BusinessRuleError } from "../lib/errors.js";
import { logger } from "../lib/logger.js";
import { audit } from "../modules/audit/audit.service.js";
import { AuditType } from "../modules/audit/audit.types.js";
import {
  FINISHED_ORDER_STATUSES,
  findOrderChannelByChannel,
  findOrderChannelByOrder,
  forgetOrderChannel,
  listOrderChannels,
  markOrderChannelClosing,
  saveOrderChannel,
  scheduleOrderChannelClose,
  type OrderChannel,
} from "../modules/order-channels/order-channel.service.js";
import { getOrderById } from "../modules/orders/order.service.js";
import { getSettings } from "../modules/settings/settings.service.js";
import type { DiscordUserRef } from "../modules/users/user.service.js";
import { fetchGuildTextChannel, fetchUnlessGone } from "./discord-errors.js";
import { sendToStaffChannel } from "./notify.js";
import { isStaff } from "./permissions.js";
import { BOT_PERMISSIONS, MEMBER_PERMISSIONS, reportDeleteFailure, STAFF_PERMISSIONS } from "./tickets.js";
import { buildChannelTranscript, timeFormat } from "./transcript.js";
import type { View } from "./types.js";
import {
  notOrderOwnerView,
  orderChannelClosedLogView,
  orderChannelClosingNowText,
  orderChannelClosingView,
  orderChannelFinishedView,
  orderChannelIntro,
} from "./ui/order-channel.ui.js";
import { text } from "./ui/v2.js";

/** Como o pedido terminou, para o aviso no canal e o motivo no registro da equipe. */
const FINISHED_WORDS: Partial<Record<OrderStatus, string>> = {
  DELIVERED: "entregue",
  CANCELLED: "cancelado",
  EXPIRED: "vencido",
  FAILED: "sem pagamento confirmado",
  REFUNDED: "reembolsado",
};

/** pedido-joao-9q2m: o nome de quem comprou e o fim do código do pedido. */
function channelName(username: string, code: string): string {
  const clean = username
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 20);
  return `pedido-${clean || "cliente"}-${code.slice(-4).toLowerCase()}`;
}

/** O canal de texto, ou null se ele não existe mais. Se o Discord só falhou agora, o erro continua. */
/**
 * Abre o canal do pedido e manda a tela do pedido (PIX e "Já paguei") marcando o cliente. Só com os
 * canais de carrinho ligados. Se o Discord não deixar, o erro sobe e a tela aparece onde a pessoa está.
 */
export async function openOrderChannel(
  guild: Guild,
  customer: DiscordUserRef,
  order: { id: string; code: string },
  view: View,
): Promise<GuildTextBasedChannel> {
  const settings = await getSettings();
  const parent = settings.orderCategoryId ?? settings.cartCategoryId;
  if (!parent) throw new BusinessRuleError("Os canais de pedido estão desligados.");
  const me = guild.members.me;
  if (!me) throw new BusinessRuleError("Não consegui verificar minhas permissões no servidor.");

  const overwrites: OverwriteResolvable[] = [
    { id: guild.roles.everyone.id, deny: [PermissionFlagsBits.ViewChannel], type: OverwriteType.Role },
    { id: customer.discordId, allow: MEMBER_PERMISSIONS, type: OverwriteType.Member },
    { id: me.id, allow: BOT_PERMISSIONS, type: OverwriteType.Member },
  ];
  for (const roleId of new Set([settings.supportRoleId, settings.adminRoleId])) {
    if (roleId) overwrites.push({ id: roleId, allow: STAFF_PERMISSIONS, type: OverwriteType.Role });
  }

  const channel = await guild.channels.create({
    name: channelName(customer.username, order.code),
    type: ChannelType.GuildText,
    parent,
    topic: `Pedido ${order.code} de ${customer.username} · pagamento e entrega · o canal some sozinho depois`,
    permissionOverwrites: overwrites,
    reason: `Canal do pedido ${order.code}`,
  });
  await saveOrderChannel({ orderId: order.id, discordId: customer.discordId, channelId: channel.id });
  await channel.send({
    components: [text(orderChannelIntro(customer.discordId, order.code)), ...view.components],
    files: view.files ?? [],
    flags: MessageFlags.IsComponentsV2,
    allowedMentions: { users: [customer.discordId] },
  });
  await audit({
    type: AuditType.OrderChannelOpened,
    actorId: customer.discordId,
    targetType: "channel",
    targetId: channel.id,
    summary: `Canal do pedido ${order.code} aberto para ${customer.username}: <#${channel.id}>`,
  });
  return channel;
}

/** Manda uma mensagem no canal do pedido (se ele tiver um). */
export async function sendToOrderChannel(client: Client, orderId: string, view: View, options: { ping?: boolean } = {}): Promise<boolean> {
  const row = await findOrderChannelByOrder(orderId);
  if (!row) return false;
  const channel = await fetchGuildTextChannel(client, row.channelId).catch(() => null);
  if (!channel) return false;
  try {
    await channel.send({
      components: options.ping ? [text(`🔔 <@${row.discordId}>`), ...view.components] : view.components,
      files: view.files ?? [],
      flags: MessageFlags.IsComponentsV2,
      allowedMentions: { users: options.ping ? [row.discordId] : [] },
    });
    return true;
  } catch (err) {
    logger.warn({ err, channelId: row.channelId }, "Não foi possível mandar mensagem no canal do pedido.");
    return false;
  }
}

/** Pedido entregue: o canal do pedido fecha sozinho daqui a uma hora. false = o pedido não tem canal. */
export async function scheduleOrderChannelCloseAfterDelivery(client: Client, orderId: string): Promise<boolean> {
  if (!(await findOrderChannelByOrder(orderId))) return false;
  const at = new Date(Date.now() + CART_CHANNEL_CLOSE_AFTER_DELIVERY_MINUTES * 60_000);
  if (await scheduleOrderChannelClose(orderId, at)) {
    const { ticketCategoryId } = await getSettings();
    await sendToOrderChannel(client, orderId, orderChannelClosingView(at, Boolean(ticketCategoryId)));
  }
  return true;
}

/** Fecha o canal: salva a conversa no canal de logs e apaga o canal alguns segundos depois. */
async function closeOrderChannel(client: Client, row: OrderChannel, actorId: string, reason: string): Promise<void> {
  // Marca primeiro: evita fechar duas vezes se a rotina e um clique coincidirem.
  if (!(await markOrderChannelClosing(row.channelId))) return;
  let channel: GuildTextBasedChannel | null;
  try {
    channel = await fetchGuildTextChannel(client, row.channelId);
  } catch (err) {
    // O registro já está marcado como fechando: a conferência periódica apaga o canal depois.
    logger.warn({ err, channelId: row.channelId }, "O Discord não respondeu ao fechar o canal do pedido; tento de novo depois.");
    return;
  }
  if (!channel) {
    await forgetOrderChannel(row.channelId);
    return;
  }

  const order = await getOrderById(row.orderId).catch(() => null);
  const code = order?.code ?? "?";
  const user = await client.users.fetch(row.discordId).catch(() => null);
  const username = user?.username ?? row.discordId;

  let transcript: Awaited<ReturnType<typeof buildChannelTranscript>> | null = null;
  try {
    transcript = await buildChannelTranscript(
      channel,
      [`Canal do pedido ${code} de ${username} (${row.discordId})`, `Aberto em: ${timeFormat.format(row.createdAt)}`, `Fechado: ${reason}`],
      `${channel.name}.txt`,
    );
  } catch (err) {
    logger.warn({ err }, "Não foi possível montar o histórico do canal do pedido.");
  }

  const log = orderChannelClosedLogView({
    code,
    discordId: row.discordId,
    username,
    reason,
    openedAt: row.createdAt,
    messages: transcript?.messages ?? 0,
    transcriptName: transcript?.name,
  });
  await sendToStaffChannel(client, { ...log, files: transcript ? [transcript.file] : [] });
  await audit({
    type: AuditType.OrderChannelClosed,
    actorId,
    targetType: "channel",
    targetId: channel.id,
    summary: `Canal do pedido ${code} de ${username} fechado (${reason}).`,
  });

  await channel
    .send({
      components: [
        text(
          orderChannelClosingNowText(TICKET_DELETE_DELAY_SECONDS, {
            closedBy: actorId,
            delivered: order?.status === "DELIVERED",
          }),
        ),
      ],
      flags: MessageFlags.IsComponentsV2,
      allowedMentions: { parse: [] },
    })
    .catch(() => undefined);
  // Se o bot reiniciar antes, checkOrderChannels termina de apagar.
  setTimeout(() => void deleteOrderChannel(client, row.channelId), TICKET_DELETE_DELAY_SECONDS * 1000).unref();
}

/** Apaga o canal (já fechado) e esquece o registro. */
async function deleteOrderChannel(client: Client, channelId: string): Promise<void> {
  try {
    const channel = await fetchUnlessGone(client.channels.fetch(channelId));
    if (channel && !channel.isDMBased()) await channel.delete("Canal do pedido fechado");
    await forgetOrderChannel(channelId);
  } catch (err) {
    await reportDeleteFailure(err, `o canal do pedido <#${channelId}>`);
  }
}

/**
 * Conferência periódica: termina de apagar os canais fechados, esquece os apagados à mão, marca o
 * fechamento dos pedidos que acabaram e fecha os que passaram da hora. Discord instável: tenta depois.
 */
export async function checkOrderChannels(client: Client): Promise<void> {
  const now = Date.now();
  for (const row of await listOrderChannels()) {
    try {
      if (row.closedAt) {
        if (now - row.closedAt.getTime() >= TICKET_DELETE_DELAY_SECONDS * 1000) await deleteOrderChannel(client, row.channelId);
        continue;
      }
      const channel = await fetchGuildTextChannel(client, row.channelId);
      if (!channel) {
        await forgetOrderChannel(row.channelId);
        continue;
      }
      const status = row.order.status;
      if (row.closeAt) {
        if (row.closeAt.getTime() <= now) await closeOrderChannel(client, row, "system", `pedido ${FINISHED_WORDS[status] ?? "encerrado"}`);
        continue;
      }
      if (!FINISHED_ORDER_STATUSES.includes(status)) continue;
      if (status === "DELIVERED") {
        await scheduleOrderChannelCloseAfterDelivery(client, row.orderId);
        continue;
      }
      const at = new Date(now + ORDER_CHANNEL_CLOSE_AFTER_FINISHED_MINUTES * 60_000);
      if (await scheduleOrderChannelClose(row.orderId, at)) {
        await sendToOrderChannel(client, row.orderId, orderChannelFinishedView(FINISHED_WORDS[status] ?? "encerrado", at));
      }
    } catch (err) {
      logger.warn({ err, channelId: row.channelId }, "Falha ao conferir o canal do pedido.");
    }
  }
}

/** Canal do pedido apagado à mão: esquece o registro. */
export async function onOrderChannelDeleted(channelId: string): Promise<void> {
  await forgetOrderChannel(channelId);
}

/**
 * Fecha o canal do pedido onde a pessoa está (botão "Fechar agora" ou /fechar): o cliente do pedido ou a
 * equipe. O pedido continua em "Meus pedidos". false = este canal não é um canal de pedido.
 */
export async function closeOrderChannelHere(i: ButtonInteraction | ChatInputCommandInteraction): Promise<boolean> {
  const row = i.channelId ? await findOrderChannelByChannel(i.channelId) : null;
  if (!row) return false;
  const reply = (components: View["components"]) =>
    i.reply({ components, flags: MessageFlags.IsComponentsV2 | MessageFlags.Ephemeral }).then(() => undefined);
  if (row.closedAt) {
    await reply([text("Esse canal já está fechando.")]);
    return true;
  }
  const isOwner = row.discordId === i.user.id;
  if (!isOwner && !(await isStaff(i))) {
    await reply(notOrderOwnerView().components);
    return true;
  }
  if (i.isButton()) await i.deferUpdate();
  else await reply([text("🔒 Fechando o canal do pedido. O pedido continua em **Meus pedidos**.")]);
  await closeOrderChannel(i.client, row, i.user.id, isOwner ? "fechado pelo cliente" : `fechado por ${i.user.username}`);
  return true;
}

/** Botão "Fechar agora" do canal do pedido. */
export async function handleOrderChannelClose(i: ButtonInteraction): Promise<void> {
  if (await closeOrderChannelHere(i)) return;
  await i.reply({ components: [text("Esse canal já está fechando.")], flags: MessageFlags.IsComponentsV2 | MessageFlags.Ephemeral });
}
