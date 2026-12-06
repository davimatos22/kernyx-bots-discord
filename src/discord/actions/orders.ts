// Ações da equipe sobre pedidos, usadas pelos botões do Discord e pela fila do painel web: o mesmo
// serviço (transição condicional, sem repetir), a mesma entrega e os mesmos avisos ao cliente.
// Cada função devolve a tela de decisão (para a equipe) e um texto curto para quem pediu.
import type { Client } from "discord.js";
import {
  confirmPayment,
  getOrderDelivery,
  isAutomaticPayment,
  markOrderDelivered,
  recoverOrder,
  refundOrder,
  rejectPayment,
} from "../../modules/orders/payment.service.js";
import { getOrderById, type OrderWithItems } from "../../modules/orders/order.service.js";
import { refundAutomaticOrder } from "../../modules/payments/provider.service.js";
import { BusinessRuleError } from "../../lib/errors.js";
import { notifyCustomer } from "../cart-channels.js";
import { afterDelivered, deliverToCustomer } from "../deliveries.js";
import { kernyxReportUrl } from "../kernyx-link.js";
import { processRoleExpirations } from "../role-grants.js";
import type { View } from "../types.js";
import { messageView } from "../ui/common.js";
import { orderDeliveredDm, orderRefundedDm, paymentDecisionView, paymentRejectedDm } from "../ui/payment.ui.js";

interface OrderActionResult {
  order: OrderWithItems;
  view: View;
  /** Resumo simples do que aconteceu (painel web). */
  message: string;
  customerNotified: boolean;
  restocked?: number;
}

const unreachable = " O cliente está com as mensagens privadas fechadas: ele vê tudo em Meus pedidos.";

export async function approveOrderPayment(client: Client, orderId: string, actorId: string): Promise<OrderActionResult> {
  const { order, delivery } = await confirmPayment(orderId, actorId);
  const customerNotified = await deliverToCustomer(client, order, delivery);
  return {
    order,
    customerNotified,
    view: paymentDecisionView(order, { staffId: actorId, customerNotified, delivery }),
    message:
      (order.status === "DELIVERED" ? `Pagamento do pedido ${order.code} confirmado e entregue.` : `Pagamento do pedido ${order.code} confirmado. Falta a entrega manual.`) +
      (customerNotified ? "" : unreachable),
  };
}

export async function rejectOrderPayment(client: Client, orderId: string, actorId: string): Promise<OrderActionResult> {
  const order = await rejectPayment(orderId, actorId);
  const customerNotified = await notifyCustomer(client, order.user.discordId, paymentRejectedDm(order, kernyxReportUrl()), order.id);
  return {
    order,
    customerNotified,
    view: paymentDecisionView(order, { staffId: actorId, customerNotified }),
    message: `Pagamento do pedido ${order.code} recusado.${customerNotified ? " O cliente foi avisado." : unreachable}`,
  };
}

export async function markOrderAsDelivered(client: Client, orderId: string, actorId: string): Promise<OrderActionResult> {
  const order = await markOrderDelivered(orderId, actorId);
  const customerNotified = await notifyCustomer(client, order.user.discordId, orderDeliveredDm(order), order.id);
  await afterDelivered(client, order);
  return {
    order,
    customerNotified,
    view: paymentDecisionView(order, { staffId: actorId, customerNotified, title: "📦 Pedido entregue" }),
    message: `Pedido ${order.code} marcado como entregue.${customerNotified ? "" : unreachable}`,
  };
}

export async function recoverAndDeliverOrder(client: Client, orderId: string, actorId: string): Promise<OrderActionResult> {
  const { order, delivery } = await recoverOrder(orderId, actorId);
  const customerNotified = await deliverToCustomer(client, order, delivery, { recovered: true });
  return {
    order,
    customerNotified,
    view: paymentDecisionView(order, { staffId: actorId, customerNotified, delivery, title: "♻️ Pedido recuperado" }),
    message: `Pedido ${order.code} recuperado.${customerNotified ? "" : unreachable}`,
  };
}

/** Reembolso: pedido do Mercado Pago devolve pela API primeiro (se o Mercado Pago recusar, nada muda). */
export async function refundOrderAndNotify(
  client: Client,
  orderId: string,
  actorId: string,
  options: { reason: string | null; restock: boolean },
): Promise<OrderActionResult> {
  const current = await getOrderById(orderId);
  const { order, restocked } = isAutomaticPayment(current)
    ? await refundAutomaticOrder(orderId, actorId, options)
    : await refundOrder(orderId, actorId, options);
  const customerNotified = await notifyCustomer(client, order.user.discordId, orderRefundedDm(order), order.id);
  await processRoleExpirations(client).catch(() => undefined); // tira o cargo se o reembolso zerou o prazo
  const decision = paymentDecisionView(order, { staffId: actorId, customerNotified });
  return {
    order,
    customerNotified,
    restocked,
    view: restocked > 0 ? { components: [...decision.components, ...messageView("info", `📦 ${restocked} unidade(s) voltaram ao estoque.`).components] } : decision,
    message:
      `Pedido ${order.code} reembolsado.` +
      (restocked > 0 ? ` ${restocked} unidade(s) voltaram ao estoque.` : "") +
      (isAutomaticPayment(order) ? " O Mercado Pago devolve o PIX ao cliente." : " Lembre-se de devolver o PIX pelo app do banco."),
  };
}

/** Reenvia a entrega por DM (ex.: o cliente apagou a mensagem). Só pedidos pagos. */
export async function resendOrderDelivery(client: Client, orderId: string): Promise<{ sent: boolean; message: string }> {
  const order = await getOrderById(orderId);
  if (order.status !== "PAID" && order.status !== "DELIVERED") throw new BusinessRuleError("Só pedidos pagos têm entrega para reenviar.");
  const sent = await deliverToCustomer(client, order, await getOrderDelivery(orderId));
  return {
    sent,
    message: sent
      ? `Entrega do pedido ${order.code} reenviada por mensagem privada.`
      : "Não consegui mandar a mensagem privada (o cliente fechou as DMs). Ele pode ver em Meus pedidos → Ver entrega.",
  };
}
