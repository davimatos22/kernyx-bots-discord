// Tickets de suporte: abrir (formulário), assumir e fechar.
import type { ButtonInteraction, ChatInputCommandInteraction, ModalSubmitInteraction } from "discord.js";
import { BusinessRuleError, PermissionError } from "../../lib/errors.js";
import { getOrderById } from "../../modules/orders/order.service.js";
import { getSettings } from "../../modules/settings/settings.service.js";
import { hasOpenActivation, latestOpenActivationOrderId } from "../../modules/activations/activation.service.js";
import { claimTicket, findTicketByChannel, getTicketById, ticketReasons } from "../../modules/tickets/ticket.service.js";
import { FIELD, optionalArg } from "../custom-ids.js";
import { isStaff, requireStaff, userRef } from "../permissions.js";
import { deferAsUpdate, openView, replyView, viewPayloadKeepingFiles } from "../respond.js";
import { channelUrl, closeTicket, deleteTicketChannel, findLiveTicket, openTicket } from "../tickets.js";
import type { ComponentHandler } from "../types.js";
import { messageView } from "../ui/common.js";
import { ticketModal } from "../ui/modals.js";
import { hexToColor } from "../ui/theme.js";
import { ticketAlreadyOpenView, ticketCloseConfirmView, ticketCreatedView, ticketWelcomeView } from "../ui/ticket.ui.js";
import { text } from "../ui/v2.js";
import { brandText } from "../ui/icons.js";

/**
 * Abre o formulário do ticket. Se o cliente já tiver um ticket aberto,
 * mostra o link dele em vez do formulário.
 */
export async function showTicketForm(i: ButtonInteraction | ChatInputCommandInteraction, orderId?: string): Promise<void> {
  const settings = await getSettings();
  if (!settings.ticketCategoryId) {
    throw new BusinessRuleError("O suporte por ticket ainda não foi configurado. Avise a administração da loja.");
  }
  if (!i.guild) {
    const where = settings.storeChannelId ? ` em ${channelUrl(settings.storeChannelId)}` : "";
    throw new BusinessRuleError(`Abra o ticket pelo servidor da loja${where} (botão 🎫 Suporte ou /suporte).`);
  }
  const live = await findLiveTicket(i.guild, i.user.id);
  if (live) {
    await replyView(i, ticketAlreadyOpenView(live.channelId, channelUrl(live.channelId)));
    return;
  }
  const order = orderId ? await getOrderById(orderId) : null;
  if (order && order.user.discordId !== i.user.id) throw new PermissionError("🔒 Este pedido não é seu.");
  const activating = order ? await hasOpenActivation(order.id) : false;
  await i.showModal(ticketModal(order?.code, order?.id, activating ? "activation" : undefined));
}

export const ticketOpen: ComponentHandler<ButtonInteraction> = (i, [orderId]) => showTicketForm(i, optionalArg(orderId));

export const ticketCreate: ComponentHandler<ModalSubmitInteraction> = (i, [rawOrderId]) =>
  openView(i, async () => {
    if (!i.guild) throw new BusinessRuleError("Use este recurso dentro do servidor.");
    const reason = i.fields.getStringSelectValues(FIELD.ticketReason)[0] ?? "other";
    if (!ticketReasons().some((r) => r.value === reason)) throw new BusinessRuleError("Assunto inválido.");
    // Ticket de ativação aberto pelo botão Suporte: liga ao plano em ativação do cliente.
    const orderId = optionalArg(rawOrderId) ?? (reason === "activation" ? await latestOpenActivationOrderId(i.user.id) : null);

    const live = await findLiveTicket(i.guild, i.user.id);
    if (live) return ticketAlreadyOpenView(live.channelId, channelUrl(live.channelId));

    const { ticket, channelId } = await openTicket(i.guild, userRef(i), {
      reason,
      description: i.fields.getTextInputValue(FIELD.ticketDescription) || null,
      orderId,
    });
    return ticketCreatedView(ticket, channelUrl(channelId), orderId ?? undefined);
  });

export const ticketClaim: ComponentHandler<ButtonInteraction> = async (i, [ticketId = ""]) => {
  await requireStaff(i);
  await deferAsUpdate(i);
  const ticket = await claimTicket(ticketId, i.user.id);
  const settings = await getSettings();
  const welcome = ticketWelcomeView(ticket, hexToColor(settings.storeColor));
  // Mantém a menção do topo da mensagem original.
  const mentions = i.message.components[0]?.type === 10 ? [text((i.message.components[0] as { content: string }).content)] : [];
  await i.editReply(viewPayloadKeepingFiles({ components: [...mentions, ...welcome.components] }));
  if (i.channel?.isSendable()) {
    await i.channel.send({
      content: brandText(`✋ <@${i.user.id}> assumiu o atendimento e já vai te ajudar, <@${ticket.user.discordId}>!`),
      allowedMentions: { users: [ticket.user.discordId] },
    });
  }
};

async function assertCanClose(i: ButtonInteraction | ChatInputCommandInteraction, ticketId: string) {
  const ticket = await getTicketById(ticketId);
  if (ticket.user.discordId !== i.user.id && !(await isStaff(i))) {
    throw new PermissionError("🔒 Só o cliente do ticket ou a equipe podem fechá-lo.");
  }
  if (ticket.status === "CLOSED") throw new BusinessRuleError("Este ticket já foi fechado.");
  return ticket;
}

/** Pergunta antes de fechar (mensagem só para quem clicou). */
export const ticketClose: ComponentHandler<ButtonInteraction> = async (i, [ticketId = ""]) => {
  if (await deleteLeftoverChannel(i, ticketId)) return;
  const ticket = await assertCanClose(i, ticketId);
  await replyView(i, ticketCloseConfirmView(ticket));
};

/**
 * Ticket já fechado, mas o canal ficou (ex.: o bot reiniciou antes de apagar):
 * o botão "Fechar" termina o serviço e apaga o canal.
 */
async function deleteLeftoverChannel(i: ButtonInteraction | ChatInputCommandInteraction, ticketId: string): Promise<boolean> {
  const ticket = await getTicketById(ticketId);
  if (ticket.status !== "CLOSED" || !ticket.channelId) return false;
  if (ticket.user.discordId !== i.user.id && !(await isStaff(i))) return false;
  await replyView(i, messageView("info", "🔒 Esse ticket já estava fechado. Apagando o canal agora."));
  await deleteTicketChannel(i.client, { id: ticket.id, number: ticket.number, channelId: ticket.channelId });
  return true;
}

/** /fechar dentro de um canal de ticket: as mesmas regras e a mesma pergunta do botão "Fechar". false = não é canal de ticket. */
export async function closeTicketHere(i: ChatInputCommandInteraction): Promise<boolean> {
  const ticket = i.channelId ? await findTicketByChannel(i.channelId) : null;
  if (!ticket) return false;
  if (await deleteLeftoverChannel(i, ticket.id)) return true;
  await replyView(i, ticketCloseConfirmView(await assertCanClose(i, ticket.id)));
  return true;
}

export const ticketCloseConfirm: ComponentHandler<ButtonInteraction> = (i, [ticketId = ""]) =>
  openView(i, async () => {
    await assertCanClose(i, ticketId);
    await closeTicket(i.client, ticketId, i.user.id);
    return messageView("success", "🔒 Ticket fechado. A conversa foi salva e enviada por mensagem privada.");
  });
