// Estatísticas da loja para o /painel: faturamento, pedidos, ranking e filas.
import { LOW_STOCK_THRESHOLD, STORE_TIMEZONE } from "../../config/constants.js";
import { type Db, prisma } from "../../database/client.js";
import type { OrderStatus } from "../../generated/prisma/client.js";
import { dayKey, shortDayLabel, startOfDay } from "../../utils/dates.js";
import { currentPriceCents } from "../products/pricing.js";
import { availabilityOf, getAvailability } from "../products/product.service.js";

export const STATS_PERIODS = {
  today: { label: "Hoje", days: 1 },
  "7d": { label: "7 dias", days: 7 },
  "30d": { label: "30 dias", days: 30 },
  all: { label: "Tudo", days: null },
} as const;

export type StatsPeriod = keyof typeof STATS_PERIODS;

export function isStatsPeriod(value: string): value is StatsPeriod {
  return value in STATS_PERIODS;
}

const PAID_STATUSES: OrderStatus[] = ["PAID", "DELIVERED"];
const LOST_STATUSES: OrderStatus[] = ["CANCELLED", "EXPIRED", "FAILED"];
/** Dias mostrados no gráfico quando o período é "Tudo". */
const CHART_DAYS_FOR_ALL = 30;

export interface StoreStats {
  period: StatsPeriod;
  since: Date | null;
  revenueCents: number;
  /**
   * Faturamento do período anterior até o mesmo ponto (hoje até agora × ontem até a mesma hora;
   * 7 ou 30 dias × os 7 ou 30 anteriores). null em "Tudo".
   */
  previousRevenueCents: number | null;
  discountCents: number;
  paidOrders: number;
  couponOrders: number;
  createdOrders: number;
  lostOrders: number;
  averageTicketCents: number;
  /** Pedidos pagos ÷ pedidos criados no período (0 a 1), ou null sem pedidos. */
  conversion: number | null;
  daily: { label: string; revenueCents: number; orders: number }[];
  topProducts: { name: string; quantity: number; revenueCents: number }[];
  topCustomers: { discordId: string; username: string; orders: number; revenueCents: number }[];
  lowStock: { name: string; available: number }[];
  queue: StoreQueue;
}

interface StoreQueue {
  pendingPayment: number;
  waitingReview: number;
  awaitingDelivery: number;
  openTickets: number;
}

async function getStoreQueue(db: Db = prisma): Promise<StoreQueue> {
  const [pendingPayment, waitingReview, awaitingDelivery, openTickets] = await Promise.all([
    db.order.count({ where: { status: "PENDING" } }),
    db.order.count({ where: { status: "WAITING_PAYMENT" } }),
    db.order.count({ where: { status: "PAID" } }),
    db.ticket.count({ where: { status: "OPEN" } }),
  ]);
  return { pendingPayment, waitingReview, awaitingDelivery, openTickets };
}

export async function getStoreStats(period: StatsPeriod, now = new Date(), db: Db = prisma): Promise<StoreStats> {
  const days = STATS_PERIODS[period].days;
  const since = days === null ? null : startOfDay(now, STORE_TIMEZONE, days - 1);
  const paidWhere = { status: { in: PAID_STATUSES }, ...(since ? { paidAt: { gte: since } } : {}) };
  const createdWhere = since ? { createdAt: { gte: since } } : {};

  const previousSince = days === null ? null : startOfDay(now, STORE_TIMEZONE, 2 * days - 1);
  const [paidAgg, previousAgg, couponOrders, createdOrders, lostOrders, topItems, topBuyers, queue] = await Promise.all([
    db.order.aggregate({ where: paidWhere, _sum: { totalCents: true, discountCents: true }, _count: { _all: true } }),
    since && previousSince
      ? db.order.aggregate({
          where: { status: { in: PAID_STATUSES }, paidAt: { gte: previousSince, lt: new Date(now.getTime() - days! * 86_400_000) } },
          _sum: { totalCents: true },
        })
      : Promise.resolve(null),
    db.order.count({ where: { ...paidWhere, couponCode: { not: null } } }),
    db.order.count({ where: createdWhere }),
    db.order.count({ where: { ...createdWhere, status: { in: LOST_STATUSES } } }),
    db.orderItem.groupBy({
      by: ["productName"],
      where: { order: paidWhere },
      _sum: { quantity: true, totalCents: true },
      orderBy: { _sum: { totalCents: "desc" } },
      take: 5,
    }),
    db.order.groupBy({
      by: ["userId"],
      where: paidWhere,
      _sum: { totalCents: true },
      _count: { _all: true },
      orderBy: { _sum: { totalCents: "desc" } },
      take: 3,
    }),
    getStoreQueue(db),
  ]);

  // Gráfico por dia: para "Hoje" mostra a última semana, para dar contexto.
  const chartDays = days === null ? CHART_DAYS_FOR_ALL : Math.max(days, 7);
  const chartSince = startOfDay(now, STORE_TIMEZONE, chartDays - 1);
  const chartOrders = await db.order.findMany({
    where: { status: { in: PAID_STATUSES }, paidAt: { gte: chartSince } },
    select: { paidAt: true, totalCents: true },
  });
  const buckets = new Map<string, { revenueCents: number; orders: number }>();
  for (let i = chartDays - 1; i >= 0; i--) {
    buckets.set(dayKey(startOfDay(now, STORE_TIMEZONE, i), STORE_TIMEZONE), { revenueCents: 0, orders: 0 });
  }
  for (const order of chartOrders) {
    if (!order.paidAt) continue;
    const bucket = buckets.get(dayKey(order.paidAt, STORE_TIMEZONE));
    if (bucket) {
      bucket.revenueCents += order.totalCents;
      bucket.orders += 1;
    }
  }

  const users = await db.user.findMany({
    where: { id: { in: topBuyers.map((b) => b.userId) } },
    select: { id: true, discordId: true, username: true },
  });

  const products = await db.product.findMany({
    where: { active: true, archivedAt: null, stockMode: { not: "UNLIMITED" } },
    select: { id: true, name: true, stockMode: true, stockCount: true },
  });
  const availability = await getAvailability(products, db);
  const lowStock = products
    .map((p) => ({ name: p.name, available: availabilityOf(availability, p.id) ?? Number.POSITIVE_INFINITY }))
    .filter((p) => p.available <= LOW_STOCK_THRESHOLD)
    .sort((a, b) => a.available - b.available)
    .slice(0, 5);

  const revenueCents = paidAgg._sum.totalCents ?? 0;
  const paidOrders = paidAgg._count._all;
  return {
    period,
    since,
    revenueCents,
    previousRevenueCents: previousAgg ? (previousAgg._sum.totalCents ?? 0) : null,
    discountCents: paidAgg._sum.discountCents ?? 0,
    paidOrders,
    couponOrders,
    createdOrders,
    lostOrders,
    averageTicketCents: paidOrders > 0 ? Math.round(revenueCents / paidOrders) : 0,
    conversion: createdOrders > 0 ? Math.min(1, paidOrders / createdOrders) : null,
    daily: [...buckets.entries()].map(([key, value]) => ({ label: shortDayLabel(key), ...value })),
    topProducts: topItems.map((item) => ({
      name: item.productName,
      quantity: item._sum.quantity ?? 0,
      revenueCents: item._sum.totalCents ?? 0,
    })),
    topCustomers: topBuyers.map((buyer) => {
      const user = users.find((u) => u.id === buyer.userId);
      return {
        discordId: user?.discordId ?? "",
        username: user?.username ?? "?",
        orders: buyer._count._all,
        revenueCents: buyer._sum.totalCents ?? 0,
      };
    }),
    lowStock,
    queue,
  };
}

/** Pedidos de uma fila do painel (para a equipe abrir e resolver). */
export async function listQueueOrders(status: "WAITING_PAYMENT" | "PAID", db: Db = prisma) {
  return db.order.findMany({
    where: { status },
    include: { user: { select: { username: true, discordId: true } } },
    orderBy: status === "WAITING_PAYMENT" ? { paymentClaimedAt: "asc" } : { paidAt: "asc" },
    take: 25,
  });
}

export interface StoreHighlights {
  /** Mais vendidos nos últimos 30 dias (só produtos ainda à venda). */
  bestSellers: { id: string; name: string; priceCents: number; sold: number }[];
  activeProducts: number;
}

/** Destaques mostrados no painel público da loja. */
export async function getStoreHighlights(now = new Date(), db: Db = prisma): Promise<StoreHighlights> {
  const since = startOfDay(now, STORE_TIMEZONE, 29);
  const visible = { active: true, archivedAt: null, category: { active: true } };
  const [sold, activeProducts] = await Promise.all([
    db.orderItem.groupBy({
      by: ["productId"],
      where: { order: { status: { in: PAID_STATUSES }, paidAt: { gte: since } }, product: visible },
      _sum: { quantity: true },
      orderBy: { _sum: { quantity: "desc" } },
      take: 3,
    }),
    db.product.count({ where: visible }),
  ]);
  const products = await db.product.findMany({
    where: { id: { in: sold.map((s) => s.productId) } },
    select: { id: true, name: true, priceCents: true, promoPriceCents: true, promoEndsAt: true },
  });
  return {
    bestSellers: sold.flatMap((row) => {
      const product = products.find((p) => p.id === row.productId);
      // Preço que vale agora (com a promoção relâmpago, se estiver valendo).
      return product
        ? [{ id: product.id, name: product.name, priceCents: currentPriceCents(product), sold: row._sum.quantity ?? 0 }]
        : [];
    }),
    activeProducts,
  };
}

export interface TopBuyer {
  discordId: string;
  username: string;
  orders: number;
  totalCents: number;
}

/** Quem mais comprou (por número de pedidos pagos; empate decide pelo valor). */
export async function getTopBuyers(days: number | null, limit = 10, now = new Date(), db: Db = prisma): Promise<TopBuyer[]> {
  const since = days === null ? undefined : new Date(now.getTime() - days * 86_400_000);
  const rows = await db.order.groupBy({
    by: ["userId"],
    where: { status: { in: PAID_STATUSES }, ...(since ? { paidAt: { gte: since } } : {}) },
    _count: { _all: true },
    _sum: { totalCents: true },
  });
  const top = rows
    .map((r) => ({ userId: r.userId, orders: r._count._all, totalCents: r._sum.totalCents ?? 0 }))
    .sort((a, b) => b.orders - a.orders || b.totalCents - a.totalCents)
    .slice(0, limit);
  const users = await db.user.findMany({
    where: { id: { in: top.map((t) => t.userId) } },
    select: { id: true, discordId: true, username: true },
  });
  return top.flatMap((t) => {
    const user = users.find((u) => u.id === t.userId);
    return user ? [{ discordId: user.discordId, username: user.username, orders: t.orders, totalCents: t.totalCents }] : [];
  });
}
