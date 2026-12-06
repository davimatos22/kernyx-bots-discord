// Botões da equipe para pagamentos e pós-venda (canal de logs, /pedido, /painel ou ficha do cliente).
// As decisões editam a própria mensagem, para todo mundo da equipe ver o que aconteceu.
import { MessageFlags, type ButtonInteraction, type ModalSubmitInteraction } from "discord.js";
import { getOrderById } from "../../modules/orders/order.service.js";
import { isAutomaticPayment } from "../../modules/orders/payment.service.js";
import {
  approveOrderPayment,
  markOrderAsDelivered,
  recoverAndDeliverOrder,
  refundOrderAndNotify,
  rejectOrderPayment,
  resendOrderDelivery,
} from "../actions/orders.js";
import { FIELD } from "../custom-ids.js";
import { isAppError, PermissionError } from "../../lib/errors.js";
import { isAdmin, requireAdmin, requireStaff } from "../permissions.js";
import { deferAsUpdate, openView, viewPayload, viewPayloadKeepingFiles } from "../respond.js";
import { orderScreen, orderViewFor } from "../screens/order.screens.js";
import type { ComponentHandler, View } from "../types.js";
import { messageView } from "../ui/common.js";
import { refundModal } from "../ui/modals.js";
import { recoverOrderConfirmView } from "../ui/order.ui.js";
import { paymentRejectConfirmView, paymentReviewView } from "../ui/payment.ui.js";

/**
 * Ninguém da equipe decide sobre um pedido próprio (aprovar, recusar, recuperar, entregar, reembolsar):
 * um atendente que compra receberia sem pagar. Só um administrador (o dono da loja) pode.
 * Pedido do Mercado Pago: reembolsar ou recuperar mexe com dinheiro de verdade, então só administradores.
 */
async function requireDecisionRights(
  i: ButtonInteraction | ModalSubmitInteraction,
  orderId: string,
  options: { money?: boolean } = {},
): Promise<void> {
  const order = await getOrderById(orderId);
  const admin = await isAdmin(i);
  if (order.user.discordId === i.user.id && !admin) {
    throw new PermissionError("🔒 Este pedido é seu: peça para outra pessoa da equipe decidir.");
  }
  if (options.money && isAutomaticPayment(order)) await requireAdmin(i);
}

/** Edita a mensagem onde o botão foi clicado, mantendo anexos. */
async function staffAction(
  i: ButtonInteraction | ModalSubmitInteraction,
  build: () => Promise<View>,
  decision?: { orderId: string; money?: boolean },
): Promise<void> {
  await requireStaff(i);
  if (decision) await requireDecisionRights(i, decision.orderId, decision);
  await deferAsUpdate(i);
  const view = await build();
  await i.editReply(viewPayloadKeepingFiles(view));
}

export const paymentApprove: ComponentHandler<ButtonInteraction> = (i, [orderId = ""]) =>
  staffAction(i, async () => (await approveOrderPayment(i.client, orderId, i.user.id)).view, { orderId });

export const paymentReject: ComponentHandler<ButtonInteraction> = (i, [orderId = ""]) =>
  staffAction(i, async () => paymentRejectConfirmView(await getOrderById(orderId)), { orderId });

export const paymentRejectConfirm: ComponentHandler<ButtonInteraction> = (i, [orderId = ""]) =>
  staffAction(i, async () => (await rejectOrderPayment(i.client, orderId, i.user.id)).view, { orderId });

/** "Voltar" das confirmações: mostra de novo a conferência ou o pedido. */
export const paymentReview: ComponentHandler<ButtonInteraction> = (i, [orderId = ""]) =>
  staffAction(i, async () => {
    const order = await getOrderById(orderId);
    if (order.status === "WAITING_PAYMENT" && !i.message.flags.has(MessageFlags.Ephemeral)) {
      return paymentReviewView(order);
    }
    return orderViewFor(order, { discordId: i.user.id, isStaff: true });
  });

export const paymentDelivered: ComponentHandler<ButtonInteraction> = (i, [orderId = ""]) =>
  staffAction(i, async () => (await markOrderAsDelivered(i.client, orderId, i.user.id)).view, { orderId });

/** Abre o pedido para a equipe numa mensagem só para quem clicou (alertas, tickets). */
export const paymentOpen: ComponentHandler<ButtonInteraction> = async (i, [orderId = ""]) => {
  await requireStaff(i);
  await openView(i, () => orderScreen(orderId, { discordId: i.user.id, isStaff: true }));
};

export const orderRecover: ComponentHandler<ButtonInteraction> = (i, [orderId = ""]) =>
  staffAction(i, async () => recoverOrderConfirmView(await getOrderById(orderId)), { orderId, money: true });

export const orderRecoverConfirm: ComponentHandler<ButtonInteraction> = (i, [orderId = ""]) =>
  staffAction(i, async () => (await recoverAndDeliverOrder(i.client, orderId, i.user.id)).view, { orderId, money: true });

/** Abre o formulário de reembolso (precisa ser a primeira resposta). */
export const orderRefund: ComponentHandler<ButtonInteraction> = async (i, [orderId = ""]) => {
  await requireStaff(i);
  await requireDecisionRights(i, orderId, { money: true });
  await i.showModal(refundModal(await getOrderById(orderId)));
};

export const orderRefundSubmit: ComponentHandler<ModalSubmitInteraction> = (i, [orderId = ""]) =>
  staffAction(i, async () => {
    const restock = i.fields.getStringSelectValues(FIELD.refundRestock)[0] === "yes";
    const reason = i.fields.getTextInputValue(FIELD.refundReason) || null;
    return (await refundOrderAndNotify(i.client, orderId, i.user.id, { reason, restock })).view;
  }, { orderId, money: true });

/** Reenvia a entrega por DM (ex.: o cliente apagou a mensagem). Não mexe na mensagem atual. */
export const orderResend: ComponentHandler<ButtonInteraction> = async (i, [orderId = ""]) => {
  await requireStaff(i);
  await i.deferReply({ flags: MessageFlags.Ephemeral });
  try {
    const { sent, message } = await resendOrderDelivery(i.client, orderId);
    await i.editReply(viewPayload(messageView(sent ? "success" : "warning", `${sent ? "📨 " : ""}${message}`)));
  } catch (err) {
    if (!isAppError(err)) throw err;
    await i.editReply(viewPayload(messageView("warning", err.userMessage)));
  }
};
