// Registro dos canais de pedido: depois do "Confirmar e pagar", o pagamento, o "Já paguei" e a entrega
// ficam num canal só daquele pedido, separado do canal de carrinho (onde a pessoa só monta o carrinho).
import { type Db, prisma } from "../../database/client.js";
import type { OrderChannel, OrderStatus } from "../../generated/prisma/client.js";

export type { OrderChannel };

/** Pedido que acabou (pago e entregue, cancelado, vencido, recusado ou reembolsado): o canal pode fechar. */
export const FINISHED_ORDER_STATUSES: readonly OrderStatus[] = ["DELIVERED", "CANCELLED", "EXPIRED", "FAILED", "REFUNDED"];

export function saveOrderChannel(input: { orderId: string; discordId: string; channelId: string }): Promise<OrderChannel> {
  return prisma.orderChannel.create({ data: input });
}

/** Canal do pedido em uso (ignora um que já está sendo fechado). */
export function findOrderChannelByOrder(orderId: string, db: Db = prisma): Promise<OrderChannel | null> {
  return db.orderChannel.findFirst({ where: { orderId, closedAt: null } });
}

/** Registro de um canal (mesmo que esteja sendo fechado). */
export function findOrderChannelByChannel(channelId: string): Promise<OrderChannel | null> {
  return prisma.orderChannel.findUnique({ where: { channelId } });
}

/** Todos os canais de pedido, com a situação do pedido (para a conferência periódica). */
export function listOrderChannels(): Promise<(OrderChannel & { order: { status: OrderStatus } })[]> {
  return prisma.orderChannel.findMany({ orderBy: { createdAt: "asc" }, include: { order: { select: { status: true } } } });
}

/**
 * Começa o fechamento: marca o registro para ninguém mais usar o canal.
 * Retorna false se outro fechamento já começou (evita fechar duas vezes).
 */
export async function markOrderChannelClosing(channelId: string): Promise<boolean> {
  const { count } = await prisma.orderChannel.updateMany({ where: { channelId, closedAt: null }, data: { closedAt: new Date() } });
  return count > 0;
}

/** Marca quando o canal fecha sozinho. Retorna false se já estava marcado (ou se o canal já está fechando). */
export async function scheduleOrderChannelClose(orderId: string, at: Date): Promise<boolean> {
  const { count } = await prisma.orderChannel.updateMany({ where: { orderId, closedAt: null, closeAt: null }, data: { closeAt: at } });
  return count > 0;
}

/** Esquece o canal (apagado pelo bot ou à mão). */
export async function forgetOrderChannel(channelId: string): Promise<void> {
  await prisma.orderChannel.deleteMany({ where: { channelId } });
}
