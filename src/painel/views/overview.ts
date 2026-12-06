// Visão geral da loja: vendas do período (com comparação), gráfico por dia, pendências da equipe, estoque
// baixo, mais vendidos, melhores clientes e últimos pedidos. Os bots e o período ficam no cabeçalho.
import type { OrderStatus } from "../../generated/prisma/client.js";
import { STATS_PERIODS, type StatsPeriod, type StoreStats } from "../../modules/stats/stats.service.js";
import { formatBRL, formatPercent, formatRelative } from "../format.js";
import { html, raw, type SafeHtml } from "../html.js";
import { ORDER_STATUS, plural } from "../labels.js";
import type { StoreStatus } from "../store-status.js";
import { barChart, dataTable, emptyState, kpis, pageHead, panel, segmented, share, status, when } from "./components.js";
import { icon } from "./icons.js";

interface RecentOrder {
  id: string;
  code: string;
  status: OrderStatus;
  totalCents: number;
  createdAt: Date;
  user: { username: string };
}

const longDate = new Intl.DateTimeFormat("pt-BR", { timeZone: "America/Sao_Paulo", weekday: "long", day: "numeric", month: "long" });

/** "Sábado, 24 de outubro". */
function todayLabel(now: Date): string {
  const text = longDate.format(now);
  return text.charAt(0).toUpperCase() + text.slice(1);
}

/** Valor do eixo do gráfico: "R$ 400", "R$ 1,2 mil". */
function compactBRL(cents: number): string {
  const reais = cents / 100;
  if (reais >= 1000) return `R$ ${(reais / 1000).toLocaleString("pt-BR", { maximumFractionDigits: 1 })} mil`;
  return `R$ ${Math.round(reais).toLocaleString("pt-BR")}`;
}

/** Situação dos bots no cabeçalho: pontinho + texto. */
function botsLine(bots: StoreStatus["bots"], modules: string[], now: Date): SafeHtml {
  const wanted = [modules.includes("loja") ? "kex" : null, modules.includes("seguranca") ? "nyx" : null].filter(Boolean) as ("kex" | "nyx")[];
  return html`<div class="bots">${wanted.map((product) => {
    const beat = bots.find((b) => b.product === product);
    const name = product === "kex" ? "Kex" : "Nyx";
    if (!beat) return status(`${name} nunca ligou`, "off");
    return beat.online ? status(`${name} online`, "ok") : status(`${name} ${product === "kex" ? "parado" : "parada"} ${formatRelative(beat.lastAt, now)}`, "bad");
  })}</div>`;
}

export function overviewBody(input: { storeId: string; stats: StoreStats; status: StoreStatus; modules: string[]; now: Date; recent: RecentOrder[] }): SafeHtml {
  const { stats, storeId } = input;
  const base = `/loja/${storeId}`;
  const previous = stats.previousRevenueCents;
  const change = previous ? Math.round(((stats.revenueCents - previous) / previous) * 100) : null;
  const versus = stats.period === "today" ? "ontem até agora" : stats.period === "all" ? "" : `${STATS_PERIODS[stats.period].label} anteriores`;
  const periodLinks = (Object.keys(STATS_PERIODS) as StatsPeriod[]).map((key) => ({
    href: key === "7d" ? base : `${base}?periodo=${key}`,
    label: STATS_PERIODS[key].label,
    active: key === stats.period,
  }));

  const todo = [
    { label: '"Já paguei" para conferir', count: stats.queue.waitingReview, href: `${base}/pedidos?status=WAITING_PAYMENT`, urgent: true },
    { label: "Pagos esperando entrega", count: stats.queue.awaitingDelivery, href: `${base}/pedidos?status=PAID`, urgent: true },
    { label: "Tickets abertos", count: stats.queue.openTickets, href: `${base}/tickets`, urgent: true },
    { label: "Aguardando pagamento", count: stats.queue.pendingPayment, href: `${base}/pedidos?status=PENDING`, urgent: false },
  ];
  const topRevenue = Math.max(1, ...stats.topProducts.map((p) => p.revenueCents));

  return html`${pageHead({
    eyebrow: todayLabel(input.now),
    title: "Visão geral",
    aside: html`${botsLine(input.status.bots, input.modules, input.now)}${segmented("Período", periodLinks)}`,
  })}
${kpis([
  {
    label: "Faturamento",
    value: formatBRL(stats.revenueCents),
    sub:
      change === null
        ? stats.period === "all"
          ? "desde o começo"
          : "sem período anterior para comparar"
        : html`<span class="${change >= 0 ? "up" : "down"}">${change >= 0 ? "▲" : "▼"} ${String(Math.abs(change))}%</span> vs. ${versus}`,
  },
  { label: "Pedidos pagos", value: String(stats.paidOrders), sub: `de ${stats.createdOrders} criados` },
  { label: "Valor médio", value: formatBRL(stats.averageTicketCents), sub: "por pedido pago" },
  { label: "Conversão", value: formatPercent(stats.conversion), sub: `${plural(Math.max(0, stats.createdOrders - stats.paidOrders), "não pago", "não pagos")}` },
  { label: "Descontos", value: formatBRL(stats.discountCents), sub: `${plural(stats.couponOrders, "pedido", "pedidos")} com cupom` },
])}
<div class="cols cols-fill">
${panel(
  "Faturamento por dia",
  stats.daily.length > 1
    ? barChart({
        label: `Faturamento por dia: ${STATS_PERIODS[stats.period].label}`,
        points: stats.daily.map((d) => ({ label: d.label, value: d.revenueCents, title: `${d.label} · ${formatBRL(d.revenueCents)} · ${plural(d.orders, "pedido", "pedidos")}` })),
        format: compactBRL,
        lastLabel: "Hoje",
      })
    : emptyState(stats.period === "today" ? "O gráfico por dia aparece nos períodos de 7 e 30 dias." : "Sem vendas no período."),
  { meta: STATS_PERIODS[stats.period].label },
)}
<div class="stack">
${panel(
  "Pendências",
  html`<ul class="todo">${todo.map(
    (t) =>
      html`<li${t.count === 0 || !t.urgent ? raw(' class="quiet"') : ""}><a href="${t.href}"><span class="dot dot-${t.count > 0 && t.urgent ? "warn" : "off"}" aria-hidden="true"></span><span>${t.label}</span><span class="n num">${String(t.count)}</span>${icon("chev", "chev")}</a></li>`,
  )}</ul>`,
  { meta: "agora", flush: true },
)}
${panel(
  "Estoque baixo",
  stats.lowStock.length
    ? html`<ul class="rows">${stats.lowStock.map((p) => html`<li><span class="grow">${p.name}</span><span class="num"><strong class="low">${String(p.available)}</strong> <span class="faint">${p.available === 1 ? "restante" : "restantes"}</span></span></li>`)}</ul>`
    : html`<p class="quiet-text">Nenhum produto à venda com 3 unidades ou menos.</p>`,
  { meta: html`<a href="${base}/produtos">Ver produtos</a>`, flush: true },
)}
</div>
</div>
<div class="cols">
${panel(
  "Mais vendidos",
  stats.topProducts.length
    ? dataTable(
        [{ label: "", role: "sub" }, { label: "Produto", role: "main" }, { label: "Unid.", num: true, role: "end2" }, { label: "Faturamento", num: true, role: "end" }],
        stats.topProducts.map((p, i) => [
          html`<span class="rank num">${String(i + 1)}</span>`,
          html`<span class="cell-name">${p.name}</span>${share(p.revenueCents / topRevenue)}`,
          html`${String(p.quantity)}<span class="m-only"> unid.</span>`,
          formatBRL(p.revenueCents),
        ]),
      )
    : emptyState("Nenhuma venda paga no período."),
  { meta: "por faturamento", flush: true },
)}
${panel(
  "Melhores clientes",
  stats.topCustomers.length
    ? dataTable(
        [{ label: "Cliente", role: "main" }, { label: "Pedidos", num: true, role: "end2" }, { label: "Total", num: true, role: "end" }],
        stats.topCustomers.map((c) => [
          html`<a class="who" href="${base}/cliente/${c.discordId}"><span class="avatar" aria-hidden="true">${c.username.slice(0, 1).toUpperCase()}</span><span class="cell-name">${c.username}</span></a>`,
          html`${String(c.orders)}<span class="m-only"> ${c.orders === 1 ? "pedido" : "pedidos"}</span>`,
          formatBRL(c.revenueCents),
        ]),
      )
    : emptyState("Nenhum cliente no período."),
  { meta: "no período", flush: true },
)}
</div>
${panel(
  "Últimos pedidos",
  input.recent.length
    ? dataTable(
        [{ label: "Pedido", role: "main" }, { label: "Cliente", role: "sub" }, { label: "Situação", role: "end2" }, { label: "Total", num: true, role: "end" }, { label: "Quando", num: true }],
        input.recent.map((o) => [
          html`<a class="code" href="${base}/pedido/${o.id}">${o.code}</a>`,
          html`<span class="cell-name">${o.user.username}</span>`,
          status(ORDER_STATUS[o.status].text, ORDER_STATUS[o.status].tone),
          formatBRL(o.totalCents),
          when(o.createdAt, input.now),
        ]),
      )
    : emptyState("Nenhum pedido ainda. Quando alguém comprar, aparece aqui.", { mascot: "kex-dormindo" }),
  { meta: html`<a href="${base}/pedidos">Ver todos</a>`, flush: true },
)}`;
}
