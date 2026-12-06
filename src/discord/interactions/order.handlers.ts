// Consulta, pagamento (PIX) e cancelamento de pedidos pelo cliente.
// Alguns destes botões também funcionam na DM com o PIX do pedido.
import {
  AttachmentBuilder,
  MessageFlags,
  type Attachment,
  type ButtonInteraction,
  type Message,
  type ModalSubmitInteraction,
  type StringSelectMenuInteraction,
} from "discord.js";
import { MAX_PROOF_BYTES } from "../../config/constants.js";
import { BusinessRuleError, isAppError, PermissionError } from "../../lib/errors.js";
import { logger } from "../../lib/logger.js";
import { cancelOrderByCustomer, getOrderById } from "../../modules/orders/order.service.js";
import { claimPayment, pixCodeForOrder } from "../../modules/orders/payment.service.js";
import { cancelProviderCharge, type SyncOutcome } from "../../modules/payments/provider.service.js";
import { checkOrder } from "../automatic-payments.js";
import { hitCooldown } from "../cooldown.js";
import type { Notice } from "../ui/common.js";
import { FIELD } from "../custom-ids.js";
import { sendToStaffChannel } from "../notify.js";
import { isStaff } from "../permissions.js";
import { openView } from "../respond.js";
import { deliveryScreen, orderScreen, orderViewFor, ordersScreen } from "../screens/order.screens.js";
import type { ComponentHandler } from "../types.js";
import { paymentClaimModal } from "../ui/modals.js";
import { cancelOrderConfirmView } from "../ui/order.ui.js";
import { paymentReviewView } from "../ui/payment.ui.js";
import { brandText } from "../ui/icons.js";

export const ordersList: ComponentHandler<ButtonInteraction> = (i) => openView(i, () => ordersScreen(i.user.id));

export const ordersSelect: ComponentHandler<StringSelectMenuInteraction> = (i) =>
  openView(i, async () => orderScreen(i.values[0] ?? "", { discordId: i.user.id, isStaff: await isStaff(i) }));

export const orderDetail: ComponentHandler<ButtonInteraction> = (i, [orderId = ""]) =>
  openView(i, async () => orderScreen(orderId, { discordId: i.user.id, isStaff: await isStaff(i) }));

export const orderCancel: ComponentHandler<ButtonInteraction> = (i, [orderId = ""]) =>
  openView(i, async () => {
    const order = await getOrderById(orderId);
    if (order.user.discordId !== i.user.id) throw new PermissionError("🔒 Este pedido não é seu.");
    return cancelOrderConfirmView(order);
  });

export const orderCancelConfirm: ComponentHandler<ButtonInteraction> = (i, [orderId = ""]) =>
  openView(i, async () => {
    const viewer = { discordId: i.user.id, isStaff: false };
    try {
      const order = await cancelOrderByCustomer(orderId, i.user.id);
      // Pedido do Mercado Pago: cancela também a cobrança, para ninguém pagar depois.
      void cancelProviderCharge(orderId).catch(() => undefined);
      return orderViewFor(order, viewer, {
        kind: "success",
        text: "Pedido cancelado. Os produtos reservados voltaram para o estoque.",
      });
    } catch (err) {
      if (isAppError(err)) return orderScreen(orderId, viewer, { kind: "error", text: err.userMessage });
      throw err;
    }
  });

/** Manda o "copia e cola" sozinho numa mensagem, para ficar fácil de copiar no celular. */
export const orderPixCode: ComponentHandler<ButtonInteraction> = async (i, [orderId = ""]) => {
  const order = await getOrderById(orderId);
  if (order.user.discordId !== i.user.id) throw new PermissionError("🔒 Este pedido não é seu.");
  if (order.status !== "PENDING") throw new BusinessRuleError("Este pedido não está mais aguardando pagamento.");
  const code = pixCodeForOrder(order);
  if (!code) throw new BusinessRuleError("O PIX deste pedido ainda está sendo gerado. Clica em **Verificar pagamento** pra tentar de novo.");
  await i.reply({ content: code, flags: MessageFlags.Ephemeral });
};

/** "Já paguei": abre o formulário (nome do pagador + comprovante). */
export const orderPaid: ComponentHandler<ButtonInteraction> = async (i, [orderId = ""]) => {
  const order = await getOrderById(orderId);
  if (order.user.discordId !== i.user.id) throw new PermissionError("🔒 Este pedido não é seu.");
  if (order.status !== "PENDING") throw new BusinessRuleError("Este pedido não está mais aguardando pagamento.");
  await i.showModal(paymentClaimModal(order));
};

const PROOF_TYPES = /^(image\/(png|jpe?g|webp|gif)|application\/pdf)/i;

/** Lê o comprovante enviado no formulário (se houver) e prepara para reenviar à equipe. */
function readProof(i: ModalSubmitInteraction): { file: AttachmentBuilder; name: string } | null {
  const uploaded: Attachment | undefined = i.fields.getUploadedFiles(FIELD.proof, false)?.first();
  if (!uploaded) return null;
  if (uploaded.size > MAX_PROOF_BYTES) {
    throw new BusinessRuleError("📎 O comprovante é muito grande (máximo 8 MB). Envie um print menor.");
  }
  if (!PROOF_TYPES.test(uploaded.contentType ?? "")) {
    throw new BusinessRuleError("📎 Envie o comprovante como imagem (PNG, JPG) ou PDF.");
  }
  const extension = uploaded.name.includes(".") ? uploaded.name.slice(uploaded.name.lastIndexOf(".")) : "";
  const name = `comprovante${extension.toLowerCase()}`;
  return { file: new AttachmentBuilder(uploaded.url, { name }), name };
}

/** O comprovante vai como resposta logo abaixo da mensagem de conferência. */
async function postProof(review: Message, proof: { file: AttachmentBuilder }, orderCode: string): Promise<boolean> {
  try {
    await review.reply({
      content: brandText(`📎 Comprovante enviado pelo cliente · pedido **${orderCode}**`),
      files: [proof.file],
      allowedMentions: { parse: [], repliedUser: false },
    });
    return true;
  } catch (err) {
    logger.warn({ err }, "Não foi possível enviar o comprovante para a equipe.");
    return false;
  }
}

export const orderPaidSubmit: ComponentHandler<ModalSubmitInteraction> = (i, [orderId = ""]) =>
  openView(i, async () => {
    const viewer = { discordId: i.user.id, isStaff: false };
    try {
      const proof = readProof(i);
      const order = await claimPayment(orderId, i.user.id, { payerName: i.fields.getTextInputValue(FIELD.payerName) });
      const review = await sendToStaffChannel(i.client, paymentReviewView(order, { proofName: proof?.name ?? null }), {
        ping: true,
      });
      if (review && proof && !(await postProof(review, proof, order.code))) {
        await review.edit({ components: paymentReviewView(order, { proofName: null }).components }).catch(() => undefined);
      }
      return orderViewFor(
        order,
        viewer,
        review
          ? { kind: "success", text: "✅ Aviso enviado! A equipe vai conferir o PIX e te avisar por mensagem privada." }
          : { kind: "warning", text: "Pagamento informado, mas não consegui avisar a equipe automaticamente. Avise um atendente." },
      );
    } catch (err) {
      if (isAppError(err)) return orderScreen(orderId, viewer, { kind: "error", text: err.userMessage });
      throw err;
    }
  });

/** O que dizer depois de conferir no Mercado Pago (o cliente vê uma versão simples; a equipe, o motivo). */
function checkNotice(outcome: SyncOutcome, staff: boolean, message?: string): Notice | undefined {
  switch (outcome) {
    case "paid":
      return { kind: "success", text: "✅ Pagamento confirmado! A entrega já foi enviada." };
    case "already_paid":
      return { kind: "info", text: "✅ Esse pedido já estava pago." };
    case "pending":
      return { kind: "info", text: "⏳ O Mercado Pago ainda não confirmou. Se você já pagou, espera uns segundos e tenta de novo." };
    case "closed":
      return { kind: "warning", text: "⌛ Esse PIX venceu sem pagamento e o pedido foi encerrado." };
    case "mismatch":
    case "error":
      return {
        kind: "warning",
        text: staff && message ? `Não consegui conferir: ${message}` : "Não consegui conferir agora. Tenta de novo em instantes; se já pagou, a equipe confere.",
      };
    default:
      return undefined;
  }
}

/** "Verificar pagamento" (pagamento automático): confere direto no Mercado Pago. */
export const orderCheck: ComponentHandler<ButtonInteraction> = (i, [orderId = ""]) =>
  openView(i, async () => {
    const order = await getOrderById(orderId);
    const staff = await isStaff(i);
    const owner = order.user.discordId === i.user.id;
    if (!owner && !staff) throw new PermissionError("🔒 Este pedido não é seu.");
    const viewer = { discordId: i.user.id, isStaff: staff && !owner };
    if (hitCooldown(i.user.id, "payment-check", 5_000) > 0) {
      return orderViewFor(order, viewer, { kind: "info", text: "⏳ Acabei de conferir. Espera uns segundos e tenta de novo." });
    }
    const result = await checkOrder(i.client, orderId, owner ? "customer_check" : "staff_check");
    return orderViewFor(result.order, viewer, checkNotice(result.outcome, viewer.isStaff, result.message));
  });

export const orderDelivery: ComponentHandler<ButtonInteraction> = (i, [orderId = ""]) =>
  openView(i, () => deliveryScreen(orderId, i.user.id));
