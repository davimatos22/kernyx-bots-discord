// Ciclo de vida do pedido: quais mudanças de status são permitidas.
import type { OrderStatus } from "../../generated/prisma/client.js";

const ORDER_TRANSITIONS: Record<OrderStatus, readonly OrderStatus[]> = {
  PENDING: ["WAITING_PAYMENT", "CANCELLED", "EXPIRED", "FAILED"],
  WAITING_PAYMENT: ["PAID", "CANCELLED", "EXPIRED", "FAILED"],
  PAID: ["DELIVERED", "REFUNDED"],
  DELIVERED: ["REFUNDED"],
  CANCELLED: [],
  EXPIRED: [],
  REFUNDED: [],
  FAILED: [],
};

/** Status em que o pedido ainda está "aberto" (segurando estoque). */
export const OPEN_ORDER_STATUSES: readonly OrderStatus[] = ["PENDING", "WAITING_PAYMENT"];

/** Status finais em que a reserva de estoque precisa ser devolvida. */
export const RELEASE_STOCK_STATUSES: readonly OrderStatus[] = ["CANCELLED", "EXPIRED", "FAILED"];

export function canTransition(from: OrderStatus, to: OrderStatus): boolean {
  return ORDER_TRANSITIONS[from].includes(to);
}

/** Lista dos status de origem que podem ir para `to`. */
export function allowedSources(to: OrderStatus): OrderStatus[] {
  return (Object.keys(ORDER_TRANSITIONS) as OrderStatus[]).filter((from) => canTransition(from, to));
}

export const ORDER_STATUS_LABELS: Record<OrderStatus, string> = {
  PENDING: "⏳ Aguardando pagamento",
  WAITING_PAYMENT: "🔎 Pagamento em análise",
  PAID: "💰 Pago",
  DELIVERED: "✅ Entregue",
  CANCELLED: "🚫 Cancelado",
  EXPIRED: "⌛ Expirado",
  REFUNDED: "↩️ Reembolsado",
  FAILED: "❌ Pagamento não confirmado",
};
