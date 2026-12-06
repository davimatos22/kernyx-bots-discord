// Avisos do Kex para o cliente: produto que voltou ao estoque e carrinho esquecido.
import { MessageFlags, type ButtonInteraction, type Client } from "discord.js";
import { logger } from "../lib/logger.js";
import { registerAuditSink } from "../modules/audit/audit.service.js";
import { AuditType } from "../modules/audit/audit.types.js";
import { takeAbandonedCarts } from "../modules/cart/cart-reminder.service.js";
import { currentPriceCents } from "../modules/products/pricing.js";
import { takeStockAlerts, toggleStockAlert } from "../modules/products/stock-alert.service.js";
import { getProductAvailability, getProductIncludingArchived } from "../modules/products/product.service.js";
import { getSettings } from "../modules/settings/settings.service.js";
import { sendDm } from "./notify.js";
import type { ComponentHandler } from "./types.js";
import { messageView } from "./ui/common.js";
import { abandonedCartDm, stockBackDm } from "./ui/payment.ui.js";

/** Botão "Me avisa quando voltar" (liga e desliga). */
export const stockAlertToggle: ComponentHandler<ButtonInteraction> = async (i, [productId = ""]) => {
  const product = await getProductIncludingArchived(productId);
  const subscribed = await toggleStockAlert(i.user.id, product.id);
  const view = messageView(
    "success",
    subscribed
      ? `🔔 Combinado! Te mando mensagem no privado quando **${product.name}** voltar.`
      : `🔕 Tudo bem, não vou mais avisar sobre **${product.name}**.`,
  );
  await i.reply({ components: view.components, flags: MessageFlags.IsComponentsV2 | MessageFlags.Ephemeral });
};

/** Produto voltou: avisa quem pediu (uma vez) e esquece a lista. */
async function notifyRestock(client: Client, productId: string): Promise<void> {
  const product = await getProductIncludingArchived(productId).catch(() => null);
  if (!product?.active || product.archivedAt || product.category?.active === false) return;
  const available = await getProductAvailability(product);
  if (available !== null && available <= 0) return;
  for (const discordId of await takeStockAlerts(productId)) {
    await sendDm(client, discordId, stockBackDm({ productId: product.id, name: product.name, priceCents: currentPriceCents(product), available }));
  }
}

const RESTOCK_EVENTS = new Set<string>([AuditType.StockAdjusted, AuditType.StockItemsAdded, AuditType.ProductStatusChanged]);

/** Escuta os ajustes de estoque e ativações de produto para avisar quem estava esperando. */
export function registerRestockAlerts(client: Client): void {
  const pending = new Map<string, NodeJS.Timeout>();
  registerAuditSink(async (event) => {
    if (!RESTOCK_EVENTS.has(event.type) || event.targetType !== "product" || !event.targetId) return;
    const productId = event.targetId;
    // Espera uns segundos: ajustes em sequência viram um aviso só.
    clearTimeout(pending.get(productId));
    const timer = setTimeout(() => {
      pending.delete(productId);
      notifyRestock(client, productId).catch((err: unknown) => logger.warn({ err }, "Falha ao avisar a volta do produto."));
    }, 5_000);
    timer.unref();
    pending.set(productId, timer);
  });
}

/** Tarefa periódica: lembra quem esqueceu itens no carrinho. */
export async function remindAbandonedCarts(client: Client): Promise<void> {
  const { cartReminderHours } = await getSettings();
  for (const cart of await takeAbandonedCarts(cartReminderHours)) {
    await sendDm(client, cart.discordId, abandonedCartDm(cart));
  }
}
