// Pedidos: lista com filtros, detalhe com linha do tempo e a planilha (CSV).
import type { OrderStatus } from "../../generated/prisma/client.js";
import { AUDIT_LABELS, type AuditTypeValue } from "../../modules/audit/audit.types.js";
import { listAuditLogs } from "../../modules/audit/audit.service.js";
import { findOrderChannelByOrder } from "../../modules/order-channels/order-channel.service.js";
import { ORDER_STATUS_LABELS } from "../../modules/orders/order-status.js";
import { getOrderById, listOrders, type OrderListFilters } from "../../modules/orders/order.service.js";
import { listPaymentEvents } from "../../modules/payments/provider.service.js";
import { isStatsPeriod } from "../../modules/stats/stats.service.js";
import { ordersCsv } from "../../modules/stats/orders-export.js";
import { listTicketsOfOrder } from "../../modules/tickets/ticket.service.js";
import { tenantDiscordCredentials } from "../../modules/tenants/tenant-registry.js";
import { NotFoundError } from "../../lib/errors.js";
import { type LoggedContext, notFound } from "../context.js";
import { raw } from "../html.js";
import { orderActions } from "../views/actions.js";
import { send } from "../respond.js";
import { layout } from "../views/layout.js";
import { orderDetailBody, ordersBody, type TimelineEntry } from "../views/orders.js";
import { loadStore, storeFrame, viewerOf } from "./store-guard.js";

/** Número da página (?pagina=), de 1 a 1000. */
export function pageParam(url: URL): number {
  const n = Number.parseInt(url.searchParams.get("pagina") ?? "1", 10);
  return Number.isFinite(n) ? Math.min(Math.max(n, 1), 1000) : 1;
}

/** Data do filtro (AAAA-MM-DD) no começo do dia em Brasília; `endOfDay` = começo do dia seguinte. */
function dayParam(value: string | null, endOfDay = false): Date | undefined {
  if (!value || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return undefined;
  const date = new Date(`${value}T00:00:00-03:00`);
  if (Number.isNaN(date.getTime())) return undefined;
  return endOfDay ? new Date(date.getTime() + 86_400_000) : date;
}

/** Remove o que não é texto simples do filtro (e limita o tamanho). */
function textParam(value: string | null): string | undefined {
  const text = value?.trim().slice(0, 60);
  return text || undefined;
}

export async function ordersPage(ctx: LoggedContext, storeId: string): Promise<void> {
  const store = await loadStore(ctx, storeId);
  const p = ctx.url.searchParams;
  const status = p.get("status");
  const filters: OrderListFilters = {
    status: status && status in ORDER_STATUS_LABELS ? (status as OrderStatus) : undefined,
    since: dayParam(p.get("de")),
    until: dayParam(p.get("ate"), true),
    customer: textParam(p.get("cliente")),
    code: textParam(p.get("codigo")),
    coupon: textParam(p.get("cupom")),
  };
  const page = pageParam(ctx.url);
  const { orders, hasNext } = await listOrders(filters, page, store.store.db);
  send(
    ctx.res,
    200,
    layout({
      title: `${store.store.name} · Pedidos`,
      ...storeFrame(store, "pedidos"),
      body: ordersBody({ storeId, params: p, orders, page, hasNext, isAdmin: store.level === "admin", now: ctx.now }),
    }),
  );
}

/** Linha do tempo: registro da loja sobre o pedido + conversas com o Mercado Pago. */
async function orderTimeline(db: Parameters<typeof listAuditLogs>[2], orderId: string): Promise<TimelineEntry[]> {
  const [{ logs }, events] = await Promise.all([listAuditLogs({ targetType: "order", targetId: orderId }, 1, db), listPaymentEvents(orderId, db)]);
  const entries: TimelineEntry[] = [
    ...logs.map((log) => {
      const summary = (log.data as { summary?: unknown } | null)?.summary;
      return {
        at: log.createdAt,
        text: typeof summary === "string" ? summary : (AUDIT_LABELS[log.type as AuditTypeValue] ?? log.type),
        who: !log.actorId || log.actorId === "system" ? "sistema" : log.actorId === "mercadopago" ? "Mercado Pago" : log.actorId,
      };
    }),
    ...events.map((e) => ({
      at: e.createdAt,
      text: `Mercado Pago: ${e.outcome}${e.providerStatus ? ` (${e.providerStatus})` : ""}`,
      who: e.source,
    })),
  ];
  return entries.sort((a, b) => a.at.getTime() - b.at.getTime());
}

export async function orderDetail(ctx: LoggedContext, storeId: string, orderId: string): Promise<void> {
  const store = await loadStore(ctx, storeId);
  // O pedido é buscado no banco DESTA loja: um id de outra loja simplesmente não existe aqui.
  const order = await getOrderById(orderId, store.store.db).catch((err: unknown) => {
    if (err instanceof NotFoundError) throw notFound();
    throw err;
  });
  const [timeline, tickets, channel] = await Promise.all([
    orderTimeline(store.store.db, order.id),
    listTicketsOfOrder(order.id, store.store.db),
    findOrderChannelByOrder(order.id, store.store.db),
  ]);
  const guildId = tenantDiscordCredentials(store.store.tenant)?.guildId;
  const channelUrl = channel && guildId ? `https://discord.com/channels/${guildId}/${channel.channelId}` : null;
  send(
    ctx.res,
    200,
    layout({
      title: `${store.store.name} · ${order.code}`,
      ...storeFrame(store, "pedidos"),
      body: orderDetailBody({ storeId, order, timeline, tickets, channelUrl, actions: store.status.readOnly ? raw("") : orderActions(viewerOf(store), order) }),
    }),
  );
}

export async function ordersCsvDownload(ctx: LoggedContext, storeId: string): Promise<void> {
  const store = await loadStore(ctx, storeId, { needed: "admin" });
  const requested = ctx.url.searchParams.get("periodo") ?? "30d";
  const period = isStatsPeriod(requested) ? requested : "30d";
  const { csv } = await ordersCsv(period, ctx.now, store.store.db);
  send(ctx.res, 200, csv, "text/csv; charset=utf-8", {
    "content-disposition": `attachment; filename="pedidos-${store.store.id}-${period}.csv"`,
  });
}
