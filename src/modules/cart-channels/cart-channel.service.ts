// Registro dos canais de carrinho: um canal privado por cliente, enquanto ele compra.
import { prisma } from "../../database/client.js";
import type { CartChannel } from "../../generated/prisma/client.js";

export type { CartChannel };

/** Pedidos que ainda precisam do canal: aguardando PIX, em conferência ou esperando entrega manual. */
const OPEN_STATUSES = ["PENDING", "WAITING_PAYMENT", "PAID"] as const;

/** Canal de carrinho em uso pelo cliente (ignora um que já está sendo fechado). */
export function findCartChannelByUser(discordId: string): Promise<CartChannel | null> {
  return prisma.cartChannel.findFirst({ where: { discordId, closedAt: null } });
}

/** Registro do cliente, mesmo que o canal esteja sendo fechado. */
export function findAnyCartChannelByUser(discordId: string): Promise<CartChannel | null> {
  return prisma.cartChannel.findUnique({ where: { discordId } });
}

/** Registro de um canal (mesmo que esteja sendo fechado). */
export function findCartChannelByChannel(channelId: string): Promise<CartChannel | null> {
  return prisma.cartChannel.findUnique({ where: { channelId } });
}

export function listCartChannels(): Promise<CartChannel[]> {
  return prisma.cartChannel.findMany({ orderBy: { createdAt: "asc" } });
}

export function saveCartChannel(discordId: string, channelId: string): Promise<CartChannel> {
  return prisma.cartChannel.upsert({
    where: { discordId },
    create: { discordId, channelId },
    update: { channelId, lastActivityAt: new Date(), closeAt: null, closedAt: null, createdAt: new Date() },
  });
}

/**
 * Começa o fechamento: marca o registro para ninguém mais usar o canal.
 * Retorna false se outro fechamento já começou (evita fechar duas vezes).
 */
export async function markCartChannelClosing(channelId: string): Promise<boolean> {
  const { count } = await prisma.cartChannel.updateMany({ where: { channelId, closedAt: null }, data: { closedAt: new Date() } });
  return count > 0;
}

/** Esquece o canal (apagado pelo bot ou à mão). Retorna o registro removido, se havia. */
export async function forgetCartChannel(channelId: string): Promise<CartChannel | null> {
  const row = await prisma.cartChannel.findUnique({ where: { channelId } });
  if (!row) return null;
  await prisma.cartChannel.delete({ where: { channelId } }).catch(() => undefined);
  return row;
}

/** O cliente mexeu no canal: adia o fechamento por abandono. */
export async function touchCartChannel(channelId: string): Promise<void> {
  await prisma.cartChannel.updateMany({ where: { channelId }, data: { lastActivityAt: new Date() } });
}

export async function scheduleCartChannelClose(discordId: string, at: Date): Promise<CartChannel | null> {
  const row = await findCartChannelByUser(discordId);
  if (!row) return null;
  return prisma.cartChannel.update({ where: { id: row.id }, data: { closeAt: at } });
}

export async function cancelCartChannelClose(channelId: string): Promise<void> {
  await prisma.cartChannel.updateMany({ where: { channelId, closeAt: { not: null } }, data: { closeAt: null } });
}

/** O cliente pagou algum pedido feito desde `since` (ex.: desde que o canal de carrinho abriu)? */
export async function hasPaidOrderSince(discordId: string, since: Date): Promise<boolean> {
  const count = await prisma.order.count({
    where: { user: { discordId }, status: { in: ["PAID", "DELIVERED"] }, createdAt: { gte: since } },
  });
  return count > 0;
}

/**
 * true se o cliente tem pedido em andamento que ainda depende do canal de carrinho (o canal não pode ser
 * apagado ainda). Pedido com canal próprio (canal do pedido) não segura o carrinho.
 */
export async function hasOpenOrders(discordId: string): Promise<boolean> {
  const count = await prisma.order.count({ where: { user: { discordId }, status: { in: [...OPEN_STATUSES] }, channel: null } });
  return count > 0;
}
