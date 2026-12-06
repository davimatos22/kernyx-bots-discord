// Ficha do cliente para a equipe: compras, gastos, tickets, avaliações e bloqueio.
import { type Db, prisma } from "../../database/client.js";
import type { Order, OrderStatus, User } from "../../generated/prisma/client.js";

export interface CustomerProfile {
  discordId: string;
  user: User | null;
  totalSpentCents: number;
  paidOrders: number;
  openOrders: number;
  lostOrders: number;
  refundedOrders: number;
  firstOrderAt: Date | null;
  lastOrderAt: Date | null;
  recentOrders: Order[];
  openTickets: number;
  totalTickets: number;
  reviews: { count: number; average: number | null };
}

const PAID: OrderStatus[] = ["PAID", "DELIVERED"];
const OPEN: OrderStatus[] = ["PENDING", "WAITING_PAYMENT"];
const LOST: OrderStatus[] = ["CANCELLED", "EXPIRED", "FAILED"];

export async function getCustomerProfile(discordId: string, db: Db = prisma): Promise<CustomerProfile> {
  const user = await db.user.findUnique({ where: { discordId } });
  if (!user) {
    return {
      discordId,
      user: null,
      totalSpentCents: 0,
      paidOrders: 0,
      openOrders: 0,
      lostOrders: 0,
      refundedOrders: 0,
      firstOrderAt: null,
      lastOrderAt: null,
      recentOrders: [],
      openTickets: 0,
      totalTickets: 0,
      reviews: { count: 0, average: null },
    };
  }

  const where = { userId: user.id };
  const [spent, byStatus, first, recentOrders, openTickets, totalTickets, reviews] = await Promise.all([
    db.order.aggregate({ where: { ...where, status: { in: PAID } }, _sum: { totalCents: true } }),
    db.order.groupBy({ by: ["status"], where, _count: { _all: true } }),
    db.order.findFirst({ where, orderBy: { createdAt: "asc" }, select: { createdAt: true } }),
    db.order.findMany({ where, orderBy: { createdAt: "desc" }, take: 10 }),
    db.ticket.count({ where: { ...where, status: "OPEN" } }),
    db.ticket.count({ where }),
    db.review.aggregate({ where: { ...where, hidden: false }, _avg: { rating: true }, _count: { _all: true } }),
  ]);

  const count = (statuses: OrderStatus[]) =>
    byStatus.filter((row) => statuses.includes(row.status)).reduce((sum, row) => sum + row._count._all, 0);

  return {
    discordId,
    user,
    totalSpentCents: spent._sum.totalCents ?? 0,
    paidOrders: count(PAID),
    openOrders: count(OPEN),
    lostOrders: count(LOST),
    refundedOrders: count(["REFUNDED"]),
    firstOrderAt: first?.createdAt ?? null,
    lastOrderAt: recentOrders[0]?.createdAt ?? null,
    recentOrders,
    openTickets,
    totalTickets,
    reviews: { count: reviews._count._all, average: reviews._avg.rating },
  };
}

export interface CustomerRow {
  discordId: string;
  username: string;
  blocked: boolean;
  paidOrders: number;
  totalSpentCents: number;
  lastOrderAt: Date | null;
}

const CUSTOMER_PAGE_SIZE = 25;

/** Clientes da loja (quem já fez pedido), por gasto, com busca por nome ou ID (painel web). */
export async function listCustomers(search: string | undefined, page = 1, db: Db = prisma): Promise<{ customers: CustomerRow[]; hasNext: boolean }> {
  const term = search?.trim();
  const users = await db.user.findMany({
    where: {
      orders: { some: {} },
      ...(term ? (/^\d{17,20}$/.test(term) ? { discordId: term } : { username: { contains: term, mode: "insensitive" } }) : {}),
    },
    orderBy: { updatedAt: "desc" },
    skip: (Math.max(1, page) - 1) * CUSTOMER_PAGE_SIZE,
    take: CUSTOMER_PAGE_SIZE + 1,
    select: { id: true, discordId: true, username: true, blockedAt: true },
  });
  const pageUsers = users.slice(0, CUSTOMER_PAGE_SIZE);
  const ids = pageUsers.map((u) => u.id);
  const [paid, last] = await Promise.all([
    db.order.groupBy({ by: ["userId"], where: { userId: { in: ids }, status: { in: PAID } }, _sum: { totalCents: true }, _count: { _all: true } }),
    db.order.groupBy({ by: ["userId"], where: { userId: { in: ids } }, _max: { createdAt: true } }),
  ]);
  return {
    customers: pageUsers.map((u) => {
      const p = paid.find((row) => row.userId === u.id);
      return {
        discordId: u.discordId,
        username: u.username,
        blocked: Boolean(u.blockedAt),
        paidOrders: p?._count._all ?? 0,
        totalSpentCents: p?._sum.totalCents ?? 0,
        lastOrderAt: last.find((row) => row.userId === u.id)?._max.createdAt ?? null,
      };
    }),
    hasNext: users.length > CUSTOMER_PAGE_SIZE,
  };
}
