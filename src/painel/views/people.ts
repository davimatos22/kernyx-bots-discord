// Pessoas no painel: clientes (lista e ficha), avaliações e tickets. O nome do cliente aparece sem o ID do
// Discord ao lado (o ID fica na ficha, para quem precisar).
import type { Order, RoleGrant } from "../../generated/prisma/client.js";
import type { CustomerProfile, CustomerRow } from "../../modules/customers/customer.service.js";
import type { TicketWithRefs } from "../../modules/tickets/ticket.service.js";
import { formatBRL, formatDateTime } from "../format.js";
import { html, raw, type SafeHtml } from "../html.js";
import { plural, ticketReason } from "../labels.js";
import { dataTable, emptyState, filters, kpis, kv, pageHead, pager, panel, segmented, status, when } from "./components.js";
import { icon } from "./icons.js";
import { statusBadge } from "./orders.js";

export function customersBody(input: { storeId: string; params: URLSearchParams; customers: CustomerRow[]; page: number; hasNext: boolean; now?: Date }): SafeHtml {
  const base = `/loja/${input.storeId}/clientes`;
  const now = input.now ?? new Date();
  const search = input.params.get("busca");
  return html`${pageHead({ title: "Clientes" })}
${filters(base, html`<div class="field"><label for="f-busca">Buscar</label><input id="f-busca" type="search" name="busca" placeholder="nome ou ID do Discord" value="${search ?? ""}"></div>`, search ? base : undefined)}
${panel(
  null,
  input.customers.length
    ? dataTable(
        [
          { label: "Cliente", role: "main" },
          { label: "Pedidos pagos", num: true, role: "sub" },
          { label: "Gasto", num: true, role: "end" },
          { label: "Último pedido", num: true },
          { label: "Situação", role: "end2" },
        ],
        input.customers.map((c) => [
          html`<a class="who" href="${base.replace("/clientes", "")}/cliente/${c.discordId}"><span class="avatar" aria-hidden="true">${c.username.slice(0, 1).toUpperCase()}</span><span class="cell-name">${c.username}</span></a>`,
          html`${String(c.paidOrders)} <span class="faint">${c.paidOrders === 1 ? "pago" : "pagos"}</span>`,
          formatBRL(c.totalSpentCents),
          when(c.lastOrderAt, now),
          c.blocked ? status("Bloqueado", "bad") : status("Pode comprar", "ok"),
        ]),
      )
    : emptyState(search ? "Nenhum cliente com essa busca." : "Nenhum cliente ainda.", search ? {} : { mascot: "kex-dormindo" }),
  { flush: true },
)}
${pager(base, input.params, input.page, input.hasNext)}`;
}

export function customerBody(input: { storeId: string; profile: CustomerProfile; grants: RoleGrant[]; now: Date; actions?: SafeHtml }): SafeHtml {
  const { profile } = input;
  const user = profile.user;
  const base = `/loja/${input.storeId}`;
  return html`${pageHead({
    back: { href: `${base}/clientes`, label: "Clientes" },
    title: user?.username ?? profile.discordId,
    aside: html`<div class="bots">${user?.blockedAt ? status("Bloqueado", "bad") : status("Pode comprar", "ok")}</div>`,
  })}
${user?.blockedAt ? html`<div class="banner banner-danger">${icon("lock")}<span>Bloqueado em ${formatDateTime(user.blockedAt)}${user.blockedReason ? `: ${user.blockedReason}` : ""}.</span></div>` : ""}
${kpis([
  { label: "Gasto", value: formatBRL(profile.totalSpentCents), sub: "pedidos pagos" },
  { label: "Pedidos pagos", value: String(profile.paidOrders), sub: `${profile.openOrders} em aberto · ${plural(profile.refundedOrders, "reembolsado", "reembolsados")}` },
  { label: "Tickets", value: String(profile.totalTickets), sub: `${plural(profile.openTickets, "aberto", "abertos")}` },
  { label: "Avaliações", value: String(profile.reviews.count), sub: profile.reviews.average === null ? "sem nota" : `média ${profile.reviews.average.toFixed(1).replace(".", ",")}` },
])}
${input.actions ?? ""}
<div class="cols">
${panel(
  "Últimos pedidos",
  profile.recentOrders.length
    ? dataTable(
        [{ label: "Pedido", role: "main" }, { label: "Situação", role: "end2" }, { label: "Total", num: true, role: "end" }, { label: "Criado", num: true, role: "sub" }],
        profile.recentOrders.map((o: Order) => [html`<a class="code" href="${base}/pedido/${o.id}">${o.code}</a>`, statusBadge(o.status), formatBRL(o.totalCents), when(o.createdAt, input.now)]),
      )
    : emptyState("Nenhum pedido."),
  { flush: true },
)}
<div class="stack">
${panel(
  "Cargos com prazo",
  input.grants.length
    ? dataTable(
        [{ label: "Cargo", role: "main" }, { label: "Vence", num: true, role: "sub" }, { label: "Situação", role: "end" }],
        input.grants.map((g) => [
          html`<span class="mono">${g.roleId}</span>`,
          g.expiresAt ? formatDateTime(g.expiresAt) : "para sempre",
          g.removedAt
            ? status("Tirado", "off")
            : g.expiresAt && g.expiresAt <= input.now
              ? status("Vencido", "warn")
              : g.appliedAt
                ? status("Ativo", "ok")
                : status("Esperando o bot dar", "warn"),
        ]),
      )
    : html`<p class="quiet-text">Nenhum cargo comprado.</p>`,
  { flush: true },
)}
${panel("Conta no Discord", kv([["ID", html`<span class="mono">${profile.discordId}</span>`], ["Primeira compra", user ? formatDateTime(user.createdAt) : null]]))}
</div>
</div>`;
}

interface ReviewRow {
  id: string;
  rating: number;
  comment: string | null;
  hidden: boolean;
  createdAt: Date;
  user: { discordId: string; username: string };
  order: { id: string; code: string };
}

function stars(rating: number): SafeHtml {
  return html`<span class="stars" aria-label="${rating} de 5">${"★".repeat(rating)}<span class="off">${"★".repeat(5 - rating)}</span></span>`;
}

export function reviewsBody(input: {
  storeId: string;
  params: URLSearchParams;
  reviews: ReviewRow[];
  rating: { average: number | null; count: number };
  page: number;
  hasNext: boolean;
  hideButton?: (r: ReviewRow) => SafeHtml;
  now?: Date;
}): SafeHtml {
  const base = `/loja/${input.storeId}/avaliacoes`;
  const now = input.now ?? new Date();
  const filter = input.params.get("ver") ?? "visible";
  return html`${pageHead({
    title: "Avaliações",
    aside: html`<span class="status">${input.rating.average === null ? "Sem avaliações ainda" : html`Média <strong class="num">${input.rating.average.toFixed(1).replace(".", ",")}</strong> de 5 · ${String(input.rating.count)} avaliações`}</span>`,
  })}
<div class="toolbar">${segmented("Quais avaliações", [
  { href: base, label: "Visíveis", active: filter === "visible" },
  { href: `${base}?ver=hidden`, label: "Ocultas", active: filter === "hidden" },
  { href: `${base}?ver=all`, label: "Todas", active: filter === "all" },
])}</div>
${panel(
  null,
  input.reviews.length
    ? dataTable(
        [
          { label: "Nota", role: "end" },
          { label: "Comentário", role: "main" },
          { label: "Cliente", role: "sub" },
          { label: "Pedido" },
          { label: "Quando", num: true, role: "end2" },
          { label: "", role: "full" },
        ],
        input.reviews.map((r) => [
          stars(r.rating),
          r.comment ? html`<span class="cell-name">${r.comment}</span>` : html`<span class="faint">sem comentário</span>`,
          html`<a href="/loja/${input.storeId}/cliente/${r.user.discordId}">${r.user.username}</a>`,
          html`<a class="code" href="/loja/${input.storeId}/pedido/${r.order.id}">${r.order.code}</a>`,
          when(r.createdAt, now),
          r.hidden ? status("Oculta", "off") : input.hideButton ? input.hideButton(r) : raw(""),
        ]),
      )
    : emptyState("Nenhuma avaliação aqui."),
  { flush: true },
)}
${pager(base, input.params, input.page, input.hasNext)}`;
}

export function ticketsBody(input: { storeId: string; params: URLSearchParams; tickets: TicketWithRefs[]; page: number; hasNext: boolean; now?: Date }): SafeHtml {
  const base = `/loja/${input.storeId}/tickets`;
  const now = input.now ?? new Date();
  const closed = input.params.get("ver") === "fechados";
  return html`${pageHead({ title: "Tickets" })}
<div class="toolbar">${segmented("Quais tickets", [
  { href: base, label: "Abertos", active: !closed },
  { href: `${base}?ver=fechados`, label: "Fechados", active: closed },
])}</div>
${panel(
  null,
  input.tickets.length
    ? dataTable(
        [
          { label: "Ticket", role: "main" },
          { label: "Cliente", role: "sub" },
          { label: "Pedido" },
          { label: "Assumido por" },
          { label: closed ? "Fechado" : "Aberto", num: true, role: "end" },
        ],
        input.tickets.map((t) => [
          html`<a href="/loja/${input.storeId}/ticket/${t.id}"><span class="code">#${String(t.number).padStart(4, "0")}</span> <span class="cell-name">${ticketReason(t.reason)}</span></a>`,
          html`<span class="cell-name">${t.user.username}</span>`,
          t.order ? html`<a class="code" href="/loja/${input.storeId}/pedido/${t.order.id}">${t.order.code}</a>` : html`<span class="faint">—</span>`,
          t.claimedBy ? html`<span class="mono">${t.claimedBy}</span>` : html`<span class="faint">ninguém</span>`,
          when(closed ? t.closedAt : t.createdAt, now),
        ]),
      )
    : emptyState(closed ? "Nenhum ticket fechado." : "Nenhum ticket aberto agora.", closed ? {} : { mascot: "kex" }),
  { flush: true },
)}
${pager(base, input.params, input.page, input.hasNext)}`;
}

export function ticketBody(input: { storeId: string; ticket: TicketWithRefs; channelUrl: string | null; actions?: SafeHtml; transcript?: SafeHtml }): SafeHtml {
  const t = input.ticket;
  const base = `/loja/${input.storeId}`;
  return html`${pageHead({
    back: { href: `${base}/tickets`, label: "Tickets" },
    eyebrow: ticketReason(t.reason),
    title: `Ticket #${String(t.number).padStart(4, "0")}`,
    aside: html`<div class="bots">${t.status === "OPEN" ? status("Aberto", "warn") : status("Fechado", "off")}</div>`,
  })}
${input.actions ?? ""}
${panel(
  "Ticket",
  kv([
    ["Cliente", html`<a href="${base}/cliente/${t.user.discordId}">${t.user.username}</a>`],
    ["Pedido", t.order ? html`<a class="code" href="${base}/pedido/${t.order.id}">${t.order.code}</a> ${statusBadge(t.order.status)}` : html`<span class="faint">—</span>`],
    ["Descrição", t.description ?? html`<span class="faint">—</span>`],
    ["Assumido por", t.claimedBy ? html`<span class="mono">${t.claimedBy}</span>` : html`<span class="faint">ninguém ainda</span>`],
    ["Aberto", formatDateTime(t.createdAt)],
    ["Fechado", t.closedAt ? html`${formatDateTime(t.closedAt)}${t.closedBy ? ` por ${t.closedBy === "system" ? "sistema" : t.closedBy}` : ""}` : null],
    ["Canal", input.channelUrl ? html`<a href="${input.channelUrl}" target="_blank" rel="noopener noreferrer">Abrir no Discord ${icon("external")}</a>` : html`<span class="faint">—</span>`],
  ]),
)}
${input.transcript ?? ""}`;
}

/** Conversa do ticket fechado (guardada por 90 dias). O texto é mostrado como veio, sem formatação. */
export function transcriptSection(transcript: { content: string; messages: number; expiresAt: Date } | null): SafeHtml {
  return panel(
    "Conversa",
    transcript
      ? html`<pre class="transcript">${transcript.content}</pre>`
      : html`<p class="note">A conversa deste ticket não está guardada (tickets fechados antes do painel, ou com mais de 90 dias).</p>`,
    { meta: transcript ? `${plural(transcript.messages, "mensagem", "mensagens")} · guardada até ${formatDateTime(transcript.expiresAt).slice(0, 10)}` : null },
  );
}
