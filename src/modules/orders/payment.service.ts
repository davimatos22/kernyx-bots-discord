// Pagamento por PIX com confirmação manual da equipe:
//  1. o pedido nasce PENDING e o cliente recebe o QR code com o valor;
//  2. o cliente avisa "Já paguei" → WAITING_PAYMENT (o pedido para de expirar);
//  3. a equipe confere no app do banco e confirma (PAID/DELIVERED) ou recusa (FAILED).
// Também ficam aqui: entrega, recuperação, reembolso, lembretes e prazos.
import { env } from "../../config/env.js";
import { prisma, TX_OPTIONS, type Db, type Tx } from "../../database/client.js";
import type { OrderStatus } from "../../generated/prisma/client.js";
import { BusinessRuleError, PermissionError } from "../../lib/errors.js";
import { logger } from "../../lib/logger.js";
import { formatBRL } from "../../utils/money.js";
import { cancelActivationForOrder, createActivationForOrder } from "../activations/activation.service.js";
import { audit } from "../audit/audit.service.js";
import { AuditType } from "../audit/audit.types.js";
import { releaseCoupon } from "../coupons/coupon.service.js";
import { MERCADO_PAGO } from "../payments/integration.js";
import { buildPixPayload } from "../payments/pix-code.js";
import { grantRolesForOrder, revokeRolesForOrder, roleExpirations } from "../roles/role-grant.service.js";
import { getSettings } from "../settings/settings.service.js";
import { consumeOrderReservations, reacquireOrderReservations, restockRefundedOrder } from "../stock/stock.service.js";
import { ORDER_STATUS_LABELS } from "./order-status.js";
import { closeOrder, getOrderById, type OrderWithItems } from "./order.service.js";

export function isAutomaticPayment(order: Pick<OrderWithItems, "paymentMethod">): boolean {
  return order.paymentMethod === MERCADO_PAGO;
}

/**
 * Texto do "PIX copia e cola" do pedido (o mesmo conteúdo do QR code), guardado na compra: no
 * Mercado Pago, o da cobrança do pedido (null enquanto ela não existe); no PIX manual, o da chave
 * que a loja usava naquele momento. Pedidos antigos, de antes disso, usam a chave do .env.
 */
export function pixCodeForOrder(order: Pick<OrderWithItems, "code" | "totalCents" | "paymentMethod" | "pixCopyPaste">): string | null {
  if (order.pixCopyPaste || isAutomaticPayment(order)) return order.pixCopyPaste;
  if (!env.PIX_KEY || !env.PIX_MERCHANT_NAME || !env.PIX_MERCHANT_CITY) return null;
  return buildPixPayload({
    key: env.PIX_KEY,
    merchantName: env.PIX_MERCHANT_NAME,
    merchantCity: env.PIX_MERCHANT_CITY,
    amountCents: order.totalCents,
    txid: order.code,
    description: order.code,
  });
}

/** Cliente avisa que já fez o PIX. A partir daqui o pedido não expira mais. */
export async function claimPayment(
  orderId: string,
  customerDiscordId: string,
  details: { payerName?: string | null } = {},
): Promise<OrderWithItems> {
  const order = await getOrderById(orderId);
  if (order.user.discordId !== customerDiscordId) throw new PermissionError("🔒 Este pedido não é seu.");
  if (isAutomaticPayment(order)) {
    throw new BusinessRuleError("Esse pedido é confirmado sozinho assim que o PIX cair. Use **Verificar pagamento**.");
  }
  if (order.status === "WAITING_PAYMENT") {
    throw new BusinessRuleError("Você já avisou o pagamento deste pedido. A equipe está conferindo.");
  }
  if (order.status !== "PENDING") {
    throw new BusinessRuleError(`Este pedido não está aguardando pagamento (${ORDER_STATUS_LABELS[order.status]}).`);
  }

  const { count } = await prisma.order.updateMany({
    where: { id: orderId, status: "PENDING", expiresAt: { gt: new Date() } },
    data: {
      status: "WAITING_PAYMENT",
      paymentClaimedAt: new Date(),
      payerName: details.payerName?.trim().slice(0, 100) || null,
    },
  });
  if (count === 0) {
    throw new BusinessRuleError(
      "⌛ O prazo de pagamento deste pedido acabou. Se você já pagou, abra um ticket de suporte e envie o comprovante.",
    );
  }

  await audit({
    type: AuditType.OrderPaymentClaimed,
    actorId: customerDiscordId,
    targetType: "order",
    targetId: orderId,
    summary: `Cliente informou o pagamento do pedido ${order.code} — ${formatBRL(order.totalCents)}.`,
  });
  return getOrderById(orderId);
}

// ---------------------------------------------------------------------
// Entrega
// ---------------------------------------------------------------------

interface DeliveryLine {
  productName: string;
  quantity: number;
  /** Conteúdo entregue (texto, link ou chaves). */
  contents: string[];
  /** Arquivos entregues (o conteúdo é carregado só na hora de enviar). */
  files: { id: string; name: string }[];
  /** Entrega "Cargo": o cargo e até quando vale (null = para sempre). */
  role?: { roleId: string; expiresAt: Date | null };
}

export interface OrderDelivery {
  lines: DeliveryLine[];
  /** true quando todos os itens foram entregues automaticamente. */
  complete: boolean;
}

/**
 * Guarda no pedido uma cópia do que será entregue (texto, link ou arquivo).
 * Assim, se o produto mudar depois, quem já comprou continua recebendo o mesmo.
 */
async function snapshotDelivery(tx: Tx, orderId: string): Promise<void> {
  const items = await tx.orderItem.findMany({
    where: { orderId },
    select: { id: true, productId: true, deliveryType: true, deliverySnapshot: true, deliveryFileId: true, deliveryRoleId: true },
  });
  for (const item of items) {
    if (item.deliveryType === "ROLE" && !item.deliveryRoleId) {
      const product = await tx.product.findUnique({ where: { id: item.productId }, select: { deliveryRoleId: true, roleDays: true } });
      if (product?.deliveryRoleId) {
        await tx.orderItem.update({
          where: { id: item.id },
          data: { deliveryRoleId: product.deliveryRoleId, roleDays: product.roleDays },
        });
      }
    }
    if ((item.deliveryType === "TEXT" || item.deliveryType === "LINK") && !item.deliverySnapshot) {
      const product = await tx.product.findUnique({ where: { id: item.productId }, select: { deliveryContent: true } });
      if (product?.deliveryContent) {
        await tx.orderItem.update({ where: { id: item.id }, data: { deliverySnapshot: product.deliveryContent } });
      }
    }
    if (item.deliveryType === "FILE" && !item.deliveryFileId) {
      const file = await tx.productFile.findFirst({
        where: { productId: item.productId },
        orderBy: { createdAt: "desc" },
        select: { id: true },
      });
      if (file) await tx.orderItem.update({ where: { id: item.id }, data: { deliveryFileId: file.id } });
    }
  }
}

/** Monta o que o cliente recebe. Conteúdo sensível: só para o dono do pedido e a equipe. */
async function buildDelivery(db: Db, orderId: string): Promise<OrderDelivery> {
  const items = await db.orderItem.findMany({
    where: { orderId },
    orderBy: { createdAt: "asc" },
    include: { deliveryFile: { select: { id: true, name: true } } },
  });
  // Pedidos pagos antes da cópia da entrega existir usam o conteúdo atual do produto.
  const legacyIds = items.filter((i) => !i.deliverySnapshot && (i.deliveryType === "TEXT" || i.deliveryType === "LINK"));
  const products = await db.product.findMany({
    where: { id: { in: legacyIds.map((i) => i.productId) } },
    select: { id: true, deliveryContent: true },
  });
  const { userId } = await db.order.findUniqueOrThrow({ where: { id: orderId }, select: { userId: true } });
  const roleIds = items.filter((i) => i.deliveryType === "ROLE" && i.deliveryRoleId).map((i) => i.deliveryRoleId!);
  const roles = await roleExpirations(db, userId, roleIds);
  const keys = await db.stockItem.findMany({
    where: { status: "SOLD", reservation: { orderItem: { orderId } } },
    select: { content: true, reservation: { select: { orderItemId: true } } },
    orderBy: [{ createdAt: "asc" }, { id: "asc" }],
  });

  const lines = items.map((item): DeliveryLine => {
    let contents: string[] = [];
    if (item.deliveryType === "KEY") {
      contents = keys.filter((k) => k.reservation?.orderItemId === item.id).map((k) => k.content);
    } else if (item.deliveryType === "TEXT" || item.deliveryType === "LINK") {
      const content = item.deliverySnapshot ?? products.find((p) => p.id === item.productId)?.deliveryContent;
      if (content) contents = [content];
    }
    const files = item.deliveryType === "FILE" && item.deliveryFile ? [item.deliveryFile] : [];
    const role =
      item.deliveryType === "ROLE" && item.deliveryRoleId && roles.has(item.deliveryRoleId)
        ? { roleId: item.deliveryRoleId, expiresAt: roles.get(item.deliveryRoleId) ?? null }
        : undefined;
    return { productName: item.productName, quantity: item.quantity, contents, files, role };
  });

  return { lines, complete: lines.every((l) => l.contents.length > 0 || l.files.length > 0 || l.role) };
}

export async function getOrderDelivery(orderId: string): Promise<OrderDelivery> {
  return buildDelivery(prisma, orderId);
}

/**
 * Baixa o estoque reservado, guarda a entrega e marca como entregue se tudo for automático.
 * Na loja oficial do Kernyx, um plano pago também abre a ativação (prazo de 72 horas a partir de agora).
 */
async function finalizePaidOrder(tx: Tx, orderId: string, now: Date): Promise<OrderDelivery> {
  await consumeOrderReservations(tx, orderId);
  await snapshotDelivery(tx, orderId);
  await grantRolesForOrder(tx, orderId, now);
  await createActivationForOrder(tx, orderId, now);
  const delivery = await buildDelivery(tx, orderId);
  if (delivery.complete) {
    await tx.order.update({ where: { id: orderId }, data: { status: "DELIVERED", deliveredAt: now } });
  }
  return delivery;
}

// ---------------------------------------------------------------------
// Decisão da equipe
// ---------------------------------------------------------------------

/** Confirma o pagamento e entrega o que for automático. */
export async function confirmPayment(
  orderId: string,
  staffDiscordId: string,
): Promise<{ order: OrderWithItems; delivery: OrderDelivery }> {
  const delivery = await prisma.$transaction(async (tx) => {
    const now = new Date();
    const { count } = await tx.order.updateMany({
      where: { id: orderId, status: "WAITING_PAYMENT" },
      data: { status: "PAID", paidAt: now, reviewedBy: staffDiscordId },
    });
    if (count === 0) {
      const current = await tx.order.findUnique({ where: { id: orderId }, select: { status: true } });
      throw new BusinessRuleError(
        current
          ? `Este pedido não está aguardando confirmação (${ORDER_STATUS_LABELS[current.status]}).`
          : "Pedido não encontrado.",
      );
    }
    return finalizePaidOrder(tx, orderId, now);
  }, TX_OPTIONS);

  const order = await getOrderById(orderId);
  await audit({
    type: AuditType.OrderPaid,
    actorId: staffDiscordId,
    targetType: "order",
    targetId: orderId,
    summary: `Pagamento do pedido ${order.code} confirmado — ${formatBRL(order.totalCents)}. ${
      delivery.complete ? "Entregue automaticamente." : "Aguardando entrega manual."
    }`,
  });
  return { order, delivery };
}

/**
 * Confirmação pela API do pagamento (Mercado Pago), já conferida por quem chama (valor, pedido e conta).
 * Uma vez só: retorna null se o pedido já estava pago. Se o PIX caiu depois de o pedido expirar ou ser
 * cancelado, recupera o pedido (reserva o estoque de novo); sem estoque, lança erro para a equipe reembolsar.
 */
export async function confirmProviderPayment(
  orderId: string,
  actorId = "mercadopago",
): Promise<{ order: OrderWithItems; delivery: OrderDelivery; recovered: boolean } | null> {
  const delivery = await prisma.$transaction(async (tx) => {
    const now = new Date();
    const { count } = await tx.order.updateMany({
      where: { id: orderId, status: { in: ["PENDING", "WAITING_PAYMENT"] } },
      data: { status: "PAID", paidAt: now, reviewedBy: actorId },
    });
    return count === 0 ? null : finalizePaidOrder(tx, orderId, now);
  }, TX_OPTIONS);

  if (delivery) {
    const order = await getOrderById(orderId);
    await audit({
      type: AuditType.OrderPaid,
      actorId,
      targetType: "order",
      targetId: orderId,
      summary: `Pagamento do pedido ${order.code} confirmado pelo Mercado Pago — ${formatBRL(order.totalCents)}. ${
        delivery.complete ? "Entregue automaticamente." : "Aguardando entrega manual."
      }`,
    });
    return { order, delivery, recovered: false };
  }

  const current = await getOrderById(orderId);
  if (!RECOVERABLE_STATUSES.includes(current.status)) return null; // já estava pago, entregue ou reembolsado
  const recovered = await recoverOrder(orderId, actorId);
  return { ...recovered, recovered: true };
}

/** Recusa o pagamento (PIX não encontrado): o pedido falha e o estoque volta. */
export async function rejectPayment(orderId: string, staffDiscordId: string): Promise<OrderWithItems> {
  const changed = await closeOrder(orderId, "FAILED", {
    reason: "Pagamento não identificado pela equipe",
    actorId: staffDiscordId,
  });
  if (!changed) {
    const order = await getOrderById(orderId);
    throw new BusinessRuleError(`Este pedido não pode mais ser recusado (${ORDER_STATUS_LABELS[order.status]}).`);
  }
  await prisma.order.update({ where: { id: orderId }, data: { reviewedBy: staffDiscordId } });
  return getOrderById(orderId);
}

/** Equipe marca como entregue um pedido pago com entrega manual. */
export async function markOrderDelivered(orderId: string, staffDiscordId: string): Promise<OrderWithItems> {
  const { count } = await prisma.order.updateMany({
    where: { id: orderId, status: "PAID" },
    data: { status: "DELIVERED", deliveredAt: new Date() },
  });
  const order = await getOrderById(orderId);
  if (count === 0) {
    throw new BusinessRuleError(`Este pedido não está aguardando entrega (${ORDER_STATUS_LABELS[order.status]}).`);
  }
  await audit({
    type: AuditType.OrderDelivered,
    actorId: staffDiscordId,
    targetType: "order",
    targetId: orderId,
    summary: `Pedido ${order.code} marcado como entregue.`,
  });
  return order;
}

/** Status de onde a equipe pode recuperar um pedido que o cliente pagou. */
export const RECOVERABLE_STATUSES: readonly OrderStatus[] = ["EXPIRED", "FAILED", "CANCELLED"];

/**
 * Recupera um pedido encerrado (expirou, foi recusado ou cancelado) quando o
 * cliente comprova que pagou: reserva o estoque de novo, conta o cupom e entrega.
 */
export async function recoverOrder(
  orderId: string,
  staffDiscordId: string,
): Promise<{ order: OrderWithItems; delivery: OrderDelivery }> {
  const delivery = await prisma.$transaction(async (tx) => {
    const now = new Date();
    const { count } = await tx.order.updateMany({
      where: { id: orderId, status: { in: [...RECOVERABLE_STATUSES] } },
      data: { status: "PAID", paidAt: now, reviewedBy: staffDiscordId, cancelReason: null, cancelledAt: null },
    });
    if (count === 0) {
      const current = await tx.order.findUnique({ where: { id: orderId }, select: { status: true } });
      throw new BusinessRuleError(
        current
          ? `Só é possível recuperar pedidos expirados, recusados ou cancelados (este está ${ORDER_STATUS_LABELS[current.status]}).`
          : "Pedido não encontrado.",
      );
    }
    await reacquireOrderReservations(tx, orderId);
    const { couponCode } = await tx.order.findUniqueOrThrow({ where: { id: orderId }, select: { couponCode: true } });
    if (couponCode) await tx.coupon.updateMany({ where: { code: couponCode }, data: { usesCount: { increment: 1 } } });
    return finalizePaidOrder(tx, orderId, now);
  }, TX_OPTIONS);

  const order = await getOrderById(orderId);
  await audit({
    type: AuditType.OrderRecovered,
    actorId: staffDiscordId,
    targetType: "order",
    targetId: orderId,
    summary: `Pedido ${order.code} recuperado e confirmado como pago — ${formatBRL(order.totalCents)}.`,
  });
  return { order, delivery };
}

/**
 * Registra o reembolso de um pedido pago. A devolução do dinheiro é feita
 * pela equipe no app do banco; aqui o pedido sai das vendas e, se pedido,
 * as unidades (de produtos por contador) voltam ao estoque.
 */
export async function refundOrder(
  orderId: string,
  staffDiscordId: string,
  options: { reason: string | null; restock: boolean },
): Promise<{ order: OrderWithItems; restocked: number }> {
  const restocked = await prisma.$transaction(async (tx) => {
    const { count } = await tx.order.updateMany({
      where: { id: orderId, status: { in: ["PAID", "DELIVERED"] } },
      data: { status: "REFUNDED", refundedAt: new Date(), refundReason: options.reason?.trim().slice(0, 300) || null },
    });
    if (count === 0) {
      const current = await tx.order.findUnique({ where: { id: orderId }, select: { status: true } });
      throw new BusinessRuleError(
        current ? `Só pedidos pagos podem ser reembolsados (este está ${ORDER_STATUS_LABELS[current.status]}).` : "Pedido não encontrado.",
      );
    }
    const { couponCode } = await tx.order.findUniqueOrThrow({ where: { id: orderId }, select: { couponCode: true } });
    if (couponCode) await releaseCoupon(tx, couponCode);
    await revokeRolesForOrder(tx, orderId, new Date());
    await cancelActivationForOrder(tx, orderId, new Date());
    return options.restock ? restockRefundedOrder(tx, orderId, staffDiscordId) : 0;
  }, TX_OPTIONS);

  const order = await getOrderById(orderId);
  await audit({
    type: AuditType.OrderRefunded,
    actorId: staffDiscordId,
    targetType: "order",
    targetId: orderId,
    summary: `Pedido ${order.code} reembolsado — ${formatBRL(order.totalCents)}${
      restocked > 0 ? ` (${restocked} unidade(s) de volta ao estoque)` : ""
    }${order.refundReason ? `. Motivo: ${order.refundReason}` : "."}`,
  });
  return { order, restocked };
}

// ---------------------------------------------------------------------
// Lembretes e prazos (rodam a cada minuto)
// ---------------------------------------------------------------------

/**
 * Pedidos que estão perto de expirar e ainda não receberam lembrete.
 * Marca o lembrete como enviado (uma única vez por pedido).
 */
export async function takeOrdersNeedingReminder(): Promise<
  { id: string; code: string; totalCents: number; expiresAt: Date; customerDiscordId: string }[]
> {
  const { reminderMinutesBefore } = await getSettings();
  const now = new Date();
  const candidates = await prisma.order.findMany({
    where: {
      status: "PENDING",
      reminderSentAt: null,
      expiresAt: { gt: now, lte: new Date(now.getTime() + reminderMinutesBefore * 60_000) },
    },
    select: { id: true, code: true, totalCents: true, expiresAt: true, user: { select: { discordId: true } } },
    take: 50,
  });

  const taken = [];
  for (const order of candidates) {
    const { count } = await prisma.order.updateMany({
      where: { id: order.id, reminderSentAt: null },
      data: { reminderSentAt: now },
    });
    if (count > 0) taken.push({ ...order, customerDiscordId: order.user.discordId });
  }
  return taken;
}

/** Filtro de "Já paguei" informado há mais tempo que o limite (pedidos antigos usam a última alteração). */
function claimedBefore(cutoff: Date) {
  return {
    status: "WAITING_PAYMENT" as const,
    OR: [{ paymentClaimedAt: { lte: cutoff } }, { paymentClaimedAt: null, updatedAt: { lte: cutoff } }],
  };
}

/** Pagamentos esperando conferência há muito tempo: lembra a equipe uma vez por pedido. */
export async function takeOrdersNeedingStaffAlert(): Promise<OrderWithItems[]> {
  const { paymentAlertMinutes } = await getSettings();
  if (paymentAlertMinutes <= 0) return [];
  const cutoff = new Date(Date.now() - paymentAlertMinutes * 60_000);
  const candidates = await prisma.order.findMany({
    where: { ...claimedBefore(cutoff), staffAlertSentAt: null },
    select: { id: true },
    take: 20,
  });
  const taken: OrderWithItems[] = [];
  for (const { id } of candidates) {
    const { count } = await prisma.order.updateMany({
      where: { id, staffAlertSentAt: null },
      data: { staffAlertSentAt: new Date() },
    });
    if (count > 0) taken.push(await getOrderById(id));
  }
  return taken;
}

/**
 * "Já paguei" que ninguém conferiu dentro do prazo: o pedido falha e o estoque
 * volta. Se o cliente realmente pagou, a equipe pode recuperar o pedido depois.
 */
export async function failStalePaymentClaims(): Promise<{ id: string; code: string; customerDiscordId: string }[]> {
  const { paymentTimeoutHours } = await getSettings();
  if (paymentTimeoutHours <= 0) return [];
  const cutoff = new Date(Date.now() - paymentTimeoutHours * 3_600_000);
  const stale = await prisma.order.findMany({
    where: claimedBefore(cutoff),
    select: { id: true, code: true, user: { select: { discordId: true } } },
    take: 20,
  });
  const failed: { id: string; code: string; customerDiscordId: string }[] = [];
  for (const order of stale) {
    try {
      const changed = await closeOrder(order.id, "FAILED", {
        reason: `Pagamento não conferido pela equipe em ${paymentTimeoutHours}h`,
        actorId: "system",
      });
      if (changed) failed.push({ id: order.id, code: order.code, customerDiscordId: order.user.discordId });
    } catch (err) {
      logger.error({ err, orderId: order.id }, "Falha ao encerrar pagamento sem conferência.");
    }
  }
  return failed;
}

/** Expira os pedidos cujo prazo de pagamento acabou (devolvendo o estoque). */
export async function expireOverdueOrders(): Promise<{ id: string; code: string; customerDiscordId: string }[]> {
  const overdue = await prisma.order.findMany({
    // Pedidos do Mercado Pago vencem pela conferência com a API (o PIX pode ter caído no último segundo).
    where: { status: "PENDING", expiresAt: { lte: new Date() }, paymentMethod: { not: MERCADO_PAGO } },
    select: { id: true, code: true, user: { select: { discordId: true } } },
    orderBy: { expiresAt: "asc" },
    take: 50,
  });

  const expired: { id: string; code: string; customerDiscordId: string }[] = [];
  for (const order of overdue) {
    try {
      const changed = await closeOrder(order.id, "EXPIRED", { reason: "Prazo de pagamento esgotado", actorId: "system" });
      if (changed) expired.push({ id: order.id, code: order.code, customerDiscordId: order.user.discordId });
    } catch (err) {
      logger.error({ err, orderId: order.id }, "Falha ao expirar pedido.");
    }
  }
  return expired;
}
