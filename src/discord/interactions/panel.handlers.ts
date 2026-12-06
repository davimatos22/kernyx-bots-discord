// /painel — estatísticas e filas (somente administradores).
import { AttachmentBuilder, type ButtonInteraction, type StringSelectMenuInteraction } from "discord.js";
import { EXPORT_LIMIT, ordersCsv } from "../../modules/stats/orders-export.js";
import { STATS_PERIODS } from "../../modules/stats/stats.service.js";
import { messageView } from "../ui/common.js";
import { env, isCentral } from "../../config/env.js";
import { activationCounts, listOpenActivations } from "../../modules/activations/activation.service.js";
import { getStoreRating } from "../../modules/reviews/review.service.js";
import { getSettings } from "../../modules/settings/settings.service.js";
import { getStoreStats, isStatsPeriod, listQueueOrders, type StatsPeriod } from "../../modules/stats/stats.service.js";
import { listOpenTickets } from "../../modules/tickets/ticket.service.js";
import { orderScreen } from "../screens/order.screens.js";
import { adminView } from "./admin.handlers.js";
import type { ComponentHandler, View } from "../types.js";
import { activationsQueueView } from "../ui/activation.ui.js";
import { openTicketsView, PANEL_IMAGE, panelView, queueOrdersView, salesPanelImageInput } from "../ui/panel.ui.js";
import { renderSalesPanelPng } from "../../modules/branding/render.js";
import { logger } from "../../lib/logger.js";
import { hexToColor } from "../ui/theme.js";

export async function panelScreen(period: StatsPeriod): Promise<View> {
  const [stats, rating, settings, activations] = await Promise.all([
    getStoreStats(period),
    getStoreRating(),
    getSettings(),
    isCentral() ? activationCounts() : Promise.resolve(null),
  ]);
  const color = hexToColor(settings.storeColor);
  // O resumo vai como imagem (faturamento, comparação e gráfico). Se o desenho falhar, vai em texto.
  try {
    const png = renderSalesPanelPng(salesPanelImageInput(stats, settings.storeColor));
    const view = panelView(stats, rating, color, activations, { image: PANEL_IMAGE });
    return { ...view, files: [new AttachmentBuilder(png, { name: PANEL_IMAGE })] };
  } catch (err) {
    logger.warn({ err }, "Não consegui desenhar a imagem do painel; usando texto.");
    return panelView(stats, rating, color, activations);
  }
}

export const panelPeriod: ComponentHandler<ButtonInteraction> = (i, [period = "today"]) =>
  adminView(i, () => panelScreen(isStatsPeriod(period) ? period : "today"));

export const panelQueue: ComponentHandler<ButtonInteraction> = (i, [queue = "review"]) =>
  adminView(i, async () => {
    if (queue === "tickets") return openTicketsView(await listOpenTickets(), env.DISCORD_GUILD_ID);
    if (queue === "activations") return activationsQueueView(await listOpenActivations());
    const kind = queue === "delivery" ? "delivery" : "review";
    return queueOrdersView(kind, await listQueueOrders(kind === "review" ? "WAITING_PAYMENT" : "PAID"));
  });

/** Planilha com os pedidos do período (só para quem clicou: tem nomes de clientes). */
export const panelExport: ComponentHandler<ButtonInteraction> = (i, [period = "30d"]) =>
  adminView(i, async () => {
    const chosen = isStatsPeriod(period) ? period : "30d";
    const { csv, count, truncated } = await ordersCsv(chosen);
    const name = `pedidos-${chosen}-${new Date().toISOString().slice(0, 10)}.csv`;
    const view = messageView(
      "success",
      `📄 Planilha com **${count} pedido(s)** (${STATS_PERIODS[chosen].label.toLowerCase()}). Abre no Excel ou no Google Planilhas.` +
        (truncated ? `\n-# Mostrando os ${EXPORT_LIMIT} mais recentes. Escolha um período menor para ver tudo.` : "") +
        "\n-# Tem nomes de clientes: guarde só com a equipe.",
    );
    return { ...view, files: [new AttachmentBuilder(Buffer.from(csv, "utf8"), { name })] };
  });

export const panelOrderSelect: ComponentHandler<StringSelectMenuInteraction> = (i) =>
  adminView(i, () => orderScreen(i.values[0] ?? "", { discordId: i.user.id, isStaff: true }));
