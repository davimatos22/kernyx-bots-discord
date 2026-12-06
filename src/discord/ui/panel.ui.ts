// /painel — estatísticas e filas de trabalho da equipe.
import { ButtonStyle, StringSelectMenuBuilder } from "discord.js";
import type { Order } from "../../generated/prisma/client.js";
import { ORDER_STATUS_LABELS } from "../../modules/orders/order-status.js";
import { formatRating, type RatingSummary } from "../../modules/reviews/review.service.js";
import type { SalesPanelInput } from "../../modules/branding/render.js";
import { STATS_PERIODS, type StatsPeriod, type StoreStats } from "../../modules/stats/stats.service.js";
import { formatTicketNumber, ticketReasonLabel, type TicketWithRefs } from "../../modules/tickets/ticket.service.js";
import { formatBRL } from "../../utils/money.js";
import { discordTime, truncate } from "../../utils/text.js";
import { CID } from "../custom-ids.js";
import type { View } from "../types.js";
import { Colors, progressBar, sparkline } from "./theme.js";
import { button, card, divider, gallery, linkButton, row, text } from "./v2.js";

const MEDALS = ["🥇", "🥈", "🥉", "4️⃣", "5️⃣"];

function percent(value: number | null): string {
  return value === null ? "—" : `${Math.round(value * 100)}%`;
}

/** Gráfico em texto: barras por dia (até 7 dias) ou minigráfico (períodos longos). */
function chartText(stats: StoreStats): string {
  const days = stats.daily;
  const best = days.reduce((a, b) => (b.revenueCents > a.revenueCents ? b : a), days[0] ?? { label: "-", revenueCents: 0, orders: 0 });
  if (days.length <= 7) {
    const max = Math.max(...days.map((d) => d.revenueCents), 0);
    const lines = days.map((d) => `${d.label} ${progressBar(d.revenueCents, max, 12)} ${formatBRL(d.revenueCents)}`);
    return `\`\`\`\n${lines.join("\n")}\n\`\`\``;
  }
  return (
    `\`\`\`\n${sparkline(days.map((d) => d.revenueCents))}\n${days[0]?.label ?? ""}${" ".repeat(Math.max(1, days.length - 10))}${days.at(-1)?.label ?? ""}\n\`\`\`` +
    (best.revenueCents > 0 ? `🏅 Melhor dia: **${best.label}** · ${formatBRL(best.revenueCents)} (${best.orders} pedido(s))` : "")
  );
}

/** Nome do arquivo da imagem do painel (anexada à mensagem). */
export const PANEL_IMAGE = "painel.png";

const IMAGE_LABELS: Record<StatsPeriod, string> = {
  today: "Vendas de hoje",
  "7d": "Vendas · últimos 7 dias",
  "30d": "Vendas · últimos 30 dias",
  all: "Vendas · desde o início",
};

/** Comparação com o período anterior: "▲ 12% em relação a ontem", "▲ R$ 50,00 a mais que ontem"... */
export function revenueChange(stats: Pick<StoreStats, "period" | "revenueCents" | "previousRevenueCents">): SalesPanelInput["change"] {
  const previous = stats.previousRevenueCents;
  if (previous === null || stats.period === "all") return null;
  const current = stats.revenueCents;
  const ref = { today: ["a ontem", "ontem"], "7d": ["aos 7 dias anteriores", "os 7 dias anteriores"], "30d": ["aos 30 dias anteriores", "os 30 dias anteriores"] }[
    stats.period
  ];
  if (current === previous) return current === 0 ? null : { text: `igual ${ref[0]}`, trend: "flat" };
  if (previous === 0) return { text: `${formatBRL(current)} a mais que ${ref[1]}`, trend: "up" };
  const pct = Math.round((Math.abs(current - previous) / previous) * 100);
  return { text: `${pct}% em relação ${ref[0]}`, trend: current > previous ? "up" : "down" };
}

/** Dados da imagem do painel (o desenho é feito em src/modules/branding/render.ts). */
export function salesPanelImageInput(stats: StoreStats, accent: string): SalesPanelInput {
  const details =
    stats.paidOrders === 0
      ? "Nenhum pedido pago no período"
      : `${stats.paidOrders} ${stats.paidOrders === 1 ? "pedido pago" : "pedidos pagos"} · valor médio por pedido ${formatBRL(stats.averageTicketCents)}` +
        (stats.conversion !== null ? ` · ${percent(stats.conversion)} dos pedidos foram pagos` : "");
  return {
    label: IMAGE_LABELS[stats.period],
    revenue: formatBRL(stats.revenueCents),
    change: revenueChange(stats),
    details,
    bars: stats.daily.map((d) => ({ label: d.label, cents: d.revenueCents, value: formatBRL(d.revenueCents) })),
    accent,
  };
}

/** activations: só na loja oficial do Kernyx. image: a imagem do painel já anexada (sem ela, o resumo vai em texto). */
export function panelView(
  stats: StoreStats,
  rating: RatingSummary,
  color: number,
  activations: { open: number; late: number } | null = null,
  options: { image?: string | null } = {},
): View {
  const period = STATS_PERIODS[stats.period];
  const { queue } = stats;

  // Os números do período, um por linha (o resumo em imagem fica logo acima).
  const kpis =
    `💰 **Faturamento:** ${formatBRL(stats.revenueCents)}\n` +
    `🧾 **Pedidos pagos:** ${stats.paidOrders} · 💵 **Valor médio por pedido:** ${formatBRL(stats.averageTicketCents)}\n` +
    `📈 **Pagos:** ${percent(stats.conversion)} dos ${stats.createdOrders} pedido(s) criados ${progressBar(stats.conversion ?? 0, 1, 10)}\n` +
    `🚫 **Cancelados/expirados:** ${stats.lostOrders} · 🎟️ **Cupons:** ${
      stats.couponOrders > 0 ? `${stats.couponOrders} pedido(s), -${formatBRL(stats.discountCents)}` : "nenhum uso"
    }\n` +
    `⭐ **Avaliação geral:** ${rating.count > 0 && rating.average !== null ? `${formatRating(rating.average)} de 5 (${rating.count})` : "sem avaliações"}`;
  // Sem a imagem, o gráfico vai em texto.
  const summary = options.image
    ? gallery({ url: `attachment://${options.image}`, description: `${IMAGE_LABELS[stats.period]}: ${formatBRL(stats.revenueCents)}` })
    : text(`### 📅 Vendas nos últimos ${stats.daily.length} dias\n${chartText(stats)}`);

  const rankings = [
    stats.topProducts.length > 0 &&
      "### 🏆 Mais vendidos\n" +
        stats.topProducts.map((p, i) => `${MEDALS[i]} **${truncate(p.name, 40)}** · ${p.quantity} un. · ${formatBRL(p.revenueCents)}`).join("\n"),
    stats.topCustomers.length > 0 &&
      "### 👑 Melhores clientes\n" +
        stats.topCustomers.map((c, i) => `${MEDALS[i]} <@${c.discordId}> · ${c.orders} pedido(s) · ${formatBRL(c.revenueCents)}`).join("\n"),
    stats.lowStock.length > 0 &&
      "### 📦 Estoque baixo\n" +
        stats.lowStock.map((p) => `${p.available <= 0 ? "❌ esgotado" : `⚠️ ${p.available} restante(s)`} · ${truncate(p.name, 40)}`).join("\n"),
  ].filter(Boolean) as string[];

  const periods = (Object.keys(STATS_PERIODS) as StatsPeriod[]).map((key) =>
    button(CID.panelPeriod(key), STATS_PERIODS[key].label, key === stats.period ? ButtonStyle.Primary : ButtonStyle.Secondary).setDisabled(
      key === stats.period,
    ),
  );
  periods.push(button(CID.panelRefresh(stats.period), "Atualizar", ButtonStyle.Secondary, "🔄"));

  // Pendências: só o que a equipe precisa resolver aparece em destaque.
  const todo = [
    queue.waitingReview > 0 && `🔎 **${queue.waitingReview}** pagamento(s) para conferir`,
    queue.awaitingDelivery > 0 && `📦 **${queue.awaitingDelivery}** entrega(s) pendente(s)`,
    queue.openTickets > 0 && `🎫 **${queue.openTickets}** ticket(s) aberto(s)`,
    activations &&
      activations.open > 0 &&
      `🚀 **${activations.open}** ativação(ões) de plano${activations.late > 0 ? ` · ⏰ **${activations.late}** atrasada(s)` : ""}`,
  ].filter(Boolean) as string[];
  const waitingPix = queue.pendingPayment > 0 ? `\n-# 💠 ${queue.pendingPayment} pedido(s) esperando o cliente pagar o PIX.` : "";

  return {
    components: [
      card(color, [
        text(
          `## 📊 Painel da loja · ${period.label}\n` +
            `-# ${stats.since ? `Desde ${discordTime(stats.since, "d")} · ` : ""}atualizado ${discordTime(new Date(), "R")}`,
        ),
        summary,
        row(...periods),
        divider(),
        text(kpis),
        rankings.length > 0 && divider(),
        rankings.length > 0 && text(rankings.join("\n")),
      ]),
      card(activations && activations.late > 0 ? Colors.danger : todo.length > 0 ? Colors.warning : Colors.success, [
        text(
          todo.length > 0
            ? `### 🧰 Pendências\n${todo.join("\n")}${waitingPix}`
            : `### ✅ Tudo em dia\nNenhum pagamento para conferir, entrega pendente ou ticket aberto.${waitingPix}`,
        ),
        row(
          button(
            CID.panelQueue("review"),
            `Conferir pagamentos (${queue.waitingReview})`,
            queue.waitingReview > 0 ? ButtonStyle.Success : ButtonStyle.Secondary,
            "🔎",
          ),
          button(CID.panelQueue("delivery"), `Entregas (${queue.awaitingDelivery})`, queue.awaitingDelivery > 0 ? ButtonStyle.Primary : ButtonStyle.Secondary, "📦"),
          button(CID.panelQueue("tickets"), `Tickets (${queue.openTickets})`, ButtonStyle.Secondary, "🎫"),
          button(CID.panelExport(stats.period), "Exportar planilha", ButtonStyle.Secondary, "📄"),
        ),
        activations &&
          row(
            button(
              CID.panelQueue("activations"),
              `Ativações de planos (${activations.open})`,
              activations.late > 0 ? ButtonStyle.Danger : activations.open > 0 ? ButtonStyle.Primary : ButtonStyle.Secondary,
              "🚀",
            ),
          ),
      ]),
    ],
  };
}

type QueueOrder = Order & { user: { username: string; discordId: string } };

export function queueOrdersView(kind: "review" | "delivery", orders: QueueOrder[]): View {
  const title = kind === "review" ? "🔎 Pagamentos para conferir" : "📦 Entregas pendentes";
  const back = row(button(CID.panelPeriod("today"), "Voltar ao painel", ButtonStyle.Secondary, "⬅️"));
  const color = kind === "review" ? Colors.warning : Colors.info;

  if (orders.length === 0) {
    return {
      components: [
        card(color, [
          text(`## ${title}\n${kind === "review" ? "Nenhum pagamento aguardando conferência. 🎉" : "Nenhuma entrega pendente. 🎉"}`),
          back,
        ]),
      ],
    };
  }

  const lines = orders.map((o) => {
    const when = kind === "review" ? o.paymentClaimedAt : o.paidAt;
    return (
      `\`${o.code}\` · **${formatBRL(o.totalCents)}** · ${o.user.username}${when ? ` · ${discordTime(when, "R")}` : ""}` +
      (o.payerName ? `\n↳ pagador: ${truncate(o.payerName, 60)}` : "")
    );
  });
  const select = new StringSelectMenuBuilder()
    .setCustomId(CID.panelOrderSelect)
    .setPlaceholder("👉 Abrir um pedido para resolver")
    .addOptions(
      orders.map((o) => ({
        label: `${o.code} · ${formatBRL(o.totalCents)}`,
        value: o.id,
        description: truncate(`${o.user.username} · ${ORDER_STATUS_LABELS[o.status]}`, 100),
      })),
    );
  return { components: [card(color, [text(`## ${title}`), divider(), text(truncate(lines.join("\n"), 3000)), row(select), back])] };
}

export function openTicketsView(tickets: TicketWithRefs[], guildId: string): View {
  const backButton = button(CID.panelPeriod("today"), "Voltar ao painel", ButtonStyle.Secondary, "⬅️");
  if (tickets.length === 0) {
    return { components: [card(Colors.pix, [text("## 🎫 Tickets abertos\nNenhum ticket aberto. 🎉"), row(backButton)])] };
  }
  const lines = tickets.map(
    (t) =>
      `**${formatTicketNumber(t.number)}** · ${t.channelId ? `<#${t.channelId}>` : "sem canal"} · ${t.user.username} · ${ticketReasonLabel(t.reason)}\n` +
      `↳ ${t.claimedBy ? `atendido por <@${t.claimedBy}>` : "⚠️ sem atendente"} · aberto ${discordTime(t.createdAt, "R")}`,
  );
  const links = tickets
    .filter((t) => t.channelId)
    .slice(0, 4)
    .map((t) => linkButton(`https://discord.com/channels/${guildId}/${t.channelId}`, formatTicketNumber(t.number)));
  return {
    components: [
      card(Colors.pix, [text("## 🎫 Tickets abertos"), divider(), text(truncate(lines.join("\n"), 3000)), row(...links, backButton)]),
    ],
  };
}
