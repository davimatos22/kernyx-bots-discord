// A cada minuto, cuida dos pedidos em andamento:
//  - perto do prazo: lembra o cliente por DM e no canal de carrinho (uma vez);
//  - prazo esgotado: expira, devolve o estoque e avisa o cliente;
//  - "Já paguei" parado: lembra a equipe e, depois do limite, encerra o pedido.
import type { Client } from "discord.js";
import { logger } from "../../lib/logger.js";
import {
  expireOverdueOrders,
  failStalePaymentClaims,
  takeOrdersNeedingReminder,
  takeOrdersNeedingStaffAlert,
} from "../../modules/orders/payment.service.js";
import { getSettings } from "../../modules/settings/settings.service.js";
import { notifyCustomer } from "../cart-channels.js";
import { sendToStaffChannel } from "../notify.js";
import { kernyxReportUrl } from "../kernyx-link.js";
import { orderExpiredDm, orderReminderDm, paymentTimedOutDm, staffPaymentAlertView } from "../ui/payment.ui.js";

export async function runOrderJobs(client: Client): Promise<void> {
  for (const order of await takeOrdersNeedingReminder()) {
    await notifyCustomer(client, order.customerDiscordId, orderReminderDm(order), order.id);
  }
  for (const order of await expireOverdueOrders()) {
    await notifyCustomer(client, order.customerDiscordId, orderExpiredDm(order.code), order.id);
  }

  const alerts = await takeOrdersNeedingStaffAlert();
  if (alerts.length > 0) {
    const { paymentAlertMinutes } = await getSettings();
    for (const order of alerts) {
      await sendToStaffChannel(client, staffPaymentAlertView(order, paymentAlertMinutes), { ping: true });
    }
  }
  for (const order of await failStalePaymentClaims()) {
    await notifyCustomer(client, order.customerDiscordId, paymentTimedOutDm(order.code, kernyxReportUrl()), order.id);
  }
}

export function logJobError(name: string) {
  return (err: unknown) => logger.error({ err }, `Falha na tarefa automática: ${name}.`);
}
