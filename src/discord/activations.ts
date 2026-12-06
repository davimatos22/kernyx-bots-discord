// Ativação dos planos da loja oficial do Kernyx no Discord: aviso ao cliente e à equipe quando o
// pagamento é confirmado, alertas de prazo (24 h, 12 h, 3 h e atraso), telas da equipe e a
// mudança de etapa (com aviso ao cliente). Nada aqui marca uma ativação como concluída sozinho.
import type { Client } from "discord.js";
import { env } from "../config/env.js";
import { logger } from "../lib/logger.js";
import {
  type ActivationStage,
  activationHistory,
  getActivationWithOrder,
  setActivationGuild,
  setActivationStage,
  takeActivationAlerts,
  takeStartNotice,
} from "../modules/activations/activation.service.js";
import { getOrderById, type OrderWithItems } from "../modules/orders/order.service.js";
import { listTicketsForOrder } from "../modules/tickets/ticket.service.js";
import { notifyCustomer } from "./cart-channels.js";
import { sendToStaffChannel } from "./notify.js";
import type { View } from "./types.js";
import {
  activationAdminView,
  activationGuildSavedView,
  activationGuildStaffView,
  activationStaffAlertView,
  activationStartedDm,
  activationUpdatedDm,
} from "./ui/activation.ui.js";
import { withNotice, type Notice } from "./ui/common.js";

/** Depois da entrega de um pedido pago: se for um plano, avisa o cliente e a equipe do prazo (uma vez). */
export async function announceActivation(client: Client, order: OrderWithItems): Promise<void> {
  if (!(await takeStartNotice(order.id))) return;
  const activation = await getActivationWithOrder(order.id);
  await notifyCustomer(client, order.user.discordId, activationStartedDm(order, activation), order.id);
  await sendToStaffChannel(client, activationStaffAlertView("inicio", activation), { ping: true });
}

/** Tarefa automática (central): alertas de prazo para a equipe. */
export async function runActivationAlerts(client: Client): Promise<void> {
  for (const { activation, key } of await takeActivationAlerts()) {
    const sent = await sendToStaffChannel(client, activationStaffAlertView(key, activation), { ping: true });
    if (!sent) logger.warn({ order: activation.order.code, key }, "Não consegui avisar a equipe sobre o prazo de uma ativação.");
  }
}

/** Tela da ativação para a equipe. */
export async function activationScreen(orderId: string, notice?: Notice): Promise<View> {
  const activation = await getActivationWithOrder(orderId);
  const [history, tickets] = await Promise.all([
    activationHistory(orderId),
    listTicketsForOrder(orderId, activation.order.user.discordId),
  ]);
  return withNotice(activationAdminView(activation, { history, tickets, guildId: env.DISCORD_GUILD_ID }), notice);
}

/** O cliente informa o servidor do bot: grava, avisa a equipe (só quando muda) e mostra a confirmação. */
export async function informActivationGuild(client: Client, orderId: string, guildId: string, customerId: string): Promise<View> {
  const { activation, changed, previous } = await setActivationGuild(orderId, guildId, customerId, env.DISCORD_GUILD_ID);
  if (changed) {
    const sent = await sendToStaffChannel(client, activationGuildStaffView(activation, previous));
    if (!sent) logger.warn({ order: activation.order.code }, "Não consegui avisar a equipe sobre o servidor informado pelo cliente.");
  }
  return activationGuildSavedView(activation.order, activation);
}

/** A equipe muda a etapa: grava e avisa o cliente. Retorna a tela e o pedido (para pedir a avaliação na ativação). */
export async function applyActivationStage(
  client: Client,
  orderId: string,
  stage: ActivationStage,
  actorId: string,
): Promise<{ view: View; order: OrderWithItems; notified: boolean | null }> {
  const { activation } = await setActivationStage(orderId, stage, actorId);
  const order = await getOrderById(orderId);
  const dm = activationUpdatedDm(order, activation);
  const notified = dm ? await notifyCustomer(client, order.user.discordId, dm, order.id) : false;
  const view = await activationScreen(orderId, {
    kind: "success",
    text: `✅ Etapa atualizada.${dm ? (notified ? " O cliente foi avisado." : " ⚠️ Não consegui avisar o cliente (mensagens privadas fechadas).") : ""}`,
  });
  return { view, order, notified: dm ? notified : null };
}
