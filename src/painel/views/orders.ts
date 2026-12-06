// Pedidos no painel: lista com filtros e detalhe (itens, valores, pagador, linha do tempo, canal, tickets).
// O conteúdo entregue (chaves, links, textos, arquivos) e o "copia e cola" do PIX nunca aparecem aqui.
import type { OrderStatus } from "../../generated/prisma/client.js";
import type { OrderWithItems } from "../../modules/orders/order.service.js";
import { formatBRL, formatDateTime } from "../format.js";
import { html, type SafeHtml } from "../html.js";
import { ORDER_STATUS } from "../labels.js";
import { dataTable, emptyState, filters, kv, pageHead, pager, panel, status, when } from "./components.js";
import { icon } from "./icons.js";

export function statusBadge(value: OrderStatus): SafeHtml {
  return status(ORDER_STATUS[value].text, ORDER_STATUS[value].tone);
}

export function ordersBody(input: {
  storeId: string;
  params: URLSearchParams;
  orders: OrderWithItems[];
  page: number;
  hasNext: boolean;
  isAdmin: boolean;
  now: Date;
}): SafeHtml {
  const p = input.params;
  const base = `/loja/${input.storeId}/pedidos`;
  const filtered = ["status", "de", "ate", "cliente", "codigo", "cupom"].some((k) => p.get(k));
  return html`${pageHead({
    title: "Pedidos",
    aside: input.isAdmin ? html`<a class="btn" href="${base}.csv?periodo=30d">${icon("download")}Planilha (30 dias)</a>` : null,
  })}
${filters(
  base,
  html`<div class="field"><label for="f-status">Situação</label><select id="f-status" name="status"><option value="">Todas</option>${(Object.keys(ORDER_STATUS) as OrderStatus[]).map(
    (s) => html`<option value="${s}"${p.get("status") === s ? html` selected` : ""}>${ORDER_STATUS[s].text}</option>`,
  )}</select></div>
  <div class="field"><label for="f-codigo">Código</label><input id="f-codigo" type="search" name="codigo" placeholder="PED-1234" value="${p.get("codigo") ?? ""}"></div>
  <div class="field"><label for="f-cliente">Cliente</label><input id="f-cliente" type="search" name="cliente" placeholder="nome" value="${p.get("cliente") ?? ""}"></div>
  <div class="field"><label for="f-cupom">Cupom</label><input id="f-cupom" type="search" name="cupom" value="${p.get("cupom") ?? ""}"></div>
  <div class="field"><label for="f-de">De</label><input id="f-de" type="date" name="de" value="${p.get("de") ?? ""}"></div>
  <div class="field"><label for="f-ate">Até</label><input id="f-ate" type="date" name="ate" value="${p.get("ate") ?? ""}"></div>`,
  filtered ? base : undefined,
)}
${panel(
  null,
  input.orders.length
    ? dataTable(
        [
          { label: "Pedido", role: "main" },
          { label: "Cliente", role: "sub" },
          { label: "Situação", role: "end2" },
          { label: "Total", num: true, role: "end" },
          { label: "Criado", num: true },
          { label: "Pago", num: true },
        ],
        input.orders.map((o) => [
          html`<a class="code" href="/loja/${input.storeId}/pedido/${o.id}">${o.code}</a>`,
          html`<span class="cell-name">${o.user.username}</span>`,
          statusBadge(o.status),
          formatBRL(o.totalCents),
          when(o.createdAt, input.now),
          when(o.paidAt, input.now),
        ]),
      )
    : emptyState(filtered ? "Nenhum pedido com esses filtros." : "Nenhum pedido ainda. Quando alguém comprar, aparece aqui.", filtered ? {} : { mascot: "kex-dormindo" }),
  { flush: true },
)}
${pager(base, p, input.page, input.hasNext)}`;
}

export interface TimelineEntry {
  at: Date;
  text: string;
  who: string | null;
}

export function orderDetailBody(input: {
  storeId: string;
  order: OrderWithItems;
  timeline: TimelineEntry[];
  tickets: { id: string; number: number; status: string }[];
  channelUrl: string | null;
  actions: SafeHtml;
}): SafeHtml {
  const o = input.order;
  const base = `/loja/${input.storeId}`;
  return html`${pageHead({
    back: { href: `${base}/pedidos`, label: "Pedidos" },
    title: `Pedido ${o.code}`,
    aside: html`<div class="bots">${statusBadge(o.status)}<span class="status">${o.paymentMethod === "MERCADO_PAGO" ? "Mercado Pago" : "PIX manual"}</span></div>`,
  })}
${input.actions}
<div class="cols">
${panel(
  "Resumo",
  kv([
    ["Cliente", html`<a href="${base}/cliente/${o.user.discordId}">${o.user.username}</a>`],
    ["Criado", formatDateTime(o.createdAt)],
    ["Prazo para pagar", formatDateTime(o.expiresAt)],
    ['"Já paguei"', o.paymentClaimedAt ? html`${formatDateTime(o.paymentClaimedAt)}${o.payerName ? html` · pagador <strong>${o.payerName}</strong>` : ""}` : null],
    ["Pago", o.paidAt ? html`${formatDateTime(o.paidAt)}${o.reviewedBy ? html` · conferido por ${o.reviewedBy === "mercadopago" ? "Mercado Pago" : o.reviewedBy}` : ""}` : null],
    ["Entregue", o.deliveredAt ? formatDateTime(o.deliveredAt) : null],
    ["Reembolsado", o.refundedAt ? html`${formatDateTime(o.refundedAt)}${o.refundReason ? html` · ${o.refundReason}` : ""}` : null],
    ["Encerrado", o.cancelledAt ? html`${formatDateTime(o.cancelledAt)}${o.cancelReason ? html` · ${o.cancelReason}` : ""}` : null],
    ["Mercado Pago", o.providerStatus ? html`${o.providerStatus}${o.providerCheckedAt ? html` · conferido ${formatDateTime(o.providerCheckedAt)}` : ""}` : null],
    ["Canal do pedido", input.channelUrl ? html`<a href="${input.channelUrl}" target="_blank" rel="noopener noreferrer">Abrir no Discord ${icon("external")}</a>` : html`<span class="faint">—</span>`],
  ]),
)}
${panel(
  "Valores",
  kv([
    ["Subtotal", html`<span class="num">${formatBRL(o.subtotalCents)}</span>`],
    ["Desconto", o.discountCents ? html`<span class="num">− ${formatBRL(o.discountCents)}</span>${o.couponCode ? html` <span class="faint">cupom <span class="code">${o.couponCode}</span></span>` : ""}` : html`<span class="faint">—</span>`],
    ["Total", html`<strong class="num">${formatBRL(o.totalCents)}</strong>`],
  ]),
)}
</div>
${panel(
  "Itens",
  dataTable(
    [{ label: "Produto", role: "main" }, { label: "Qtd.", num: true, role: "sub" }, { label: "Unitário", num: true }, { label: "Total", num: true, role: "end" }],
    o.items.map((i) => [html`<span class="cell-name">${i.productName}</span>`, `${i.quantity}×`, formatBRL(i.unitPriceCents), formatBRL(i.totalCents)]),
  ),
  { flush: true },
)}
<div class="cols">
${panel(
  "Linha do tempo",
  input.timeline.length
    ? html`<ul class="timeline">${input.timeline.map((t) => html`<li><time>${formatDateTime(t.at)}${t.who ? ` · ${t.who}` : ""}</time>${t.text}</li>`)}</ul>`
    : emptyState("Nada registrado ainda."),
)}
${panel(
  "Tickets deste pedido",
  input.tickets.length
    ? html`<ul class="rows">${input.tickets.map(
        (t) => html`<li><a class="grow" href="${base}/ticket/${t.id}">Ticket #${String(t.number).padStart(4, "0")}</a>${status(t.status === "OPEN" ? "Aberto" : "Fechado", t.status === "OPEN" ? "warn" : "off")}</li>`,
      )}</ul>`
    : html`<p class="quiet-text">Nenhum ticket sobre este pedido.</p>`,
  { flush: true },
)}
</div>`;
}
