// Entrega de um pedido pago (confirmado pela equipe ou pelo Mercado Pago): cargo, mensagem com os
// itens por DM e no canal de carrinho, cargo de cliente, pedido de avaliação e fechamento do canal.
import type { Client } from "discord.js";
import { logger } from "../lib/logger.js";
import { hasOpenActivation } from "../modules/activations/activation.service.js";
import type { OrderWithItems } from "../modules/orders/order.service.js";
import type { OrderDelivery } from "../modules/orders/payment.service.js";
import { hasReview } from "../modules/reviews/review.service.js";
import { getSettings } from "../modules/settings/settings.service.js";
import { announceActivation } from "./activations.js";
import { notifyCustomer, scheduleCloseAfterDelivery } from "./cart-channels.js";
import { grantCustomerRole } from "./customer-role.js";
import { sendDm } from "./notify.js";
import { applyPendingRoleGrants } from "./role-grants.js";
import { deliveryFiles } from "./screens/order.screens.js";
import { paymentConfirmedDm } from "./ui/payment.ui.js";
import { reviewRequestDm } from "./ui/review.ui.js";
import { hexToColor } from "./ui/theme.js";

/**
 * Depois de entregue, pede uma avaliação ao cliente (uma vez por pedido). Um plano da loja oficial
 * só pede depois de ativado (o cargo chega na hora, mas o bot ainda não está pronto).
 */
export async function requestReviewIfDelivered(client: Client, order: OrderWithItems): Promise<void> {
  if (order.status !== "DELIVERED" || (await hasReview(order.id)) || (await hasOpenActivation(order.id))) return;
  await sendDm(client, order.user.discordId, reviewRequestDm(order));
}

/** Pedido entregue: cargo de cliente, avaliação e fechamento do canal de carrinho. */
export async function afterDelivered(client: Client, order: OrderWithItems): Promise<void> {
  if (order.status !== "DELIVERED") return;
  await grantCustomerRole(client, order.user.discordId).catch(() => undefined);
  await requestReviewIfDelivered(client, order);
  await scheduleCloseAfterDelivery(client, order.user.discordId, order.id);
}

/** Manda a entrega por DM e no canal de carrinho (com arquivos). Retorna true se o cliente recebeu. */
export async function deliverToCustomer(
  client: Client,
  order: OrderWithItems,
  delivery: OrderDelivery,
  options: { recovered?: boolean } = {},
): Promise<boolean> {
  const settings = await getSettings();
  // Cargo comprado: dá antes da mensagem chegar (se falhar, a equipe é avisada e o bot tenta de novo).
  if (delivery.lines.some((l) => l.role)) await applyPendingRoleGrants(client).catch(() => undefined);
  const files = await deliveryFiles(delivery);
  const sent = await notifyCustomer(
    client,
    order.user.discordId,
    paymentConfirmedDm(order, delivery, hexToColor(settings.storeColor), { files, recovered: options.recovered }),
    order.id,
  );
  // Mesmo sem conseguir avisar (DM fechada), o cliente ganha o cargo de cliente.
  await afterDelivered(client, order);
  // Plano da loja oficial: prazo de ativação para o cliente e alerta para a equipe (uma vez).
  await announceActivation(client, order).catch((err: unknown) => logger.warn({ err }, "Não consegui avisar o prazo de ativação do plano."));
  return sent;
}
