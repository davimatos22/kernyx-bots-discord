// Regras de negócio dos pedidos: finalizar carrinho, consultar,
// cancelar e fechar pedidos devolvendo o estoque.
import { MAX_OPEN_ORDERS_PER_USER, ORDERS_LIST_LIMIT } from "../../config/constants.js";
import { currentPriceCents } from "../products/pricing.js";
import { type Db, isUniqueConstraintError, prisma, TX_OPTIONS } from "../../database/client.js";
import type { Order, OrderItem, OrderStatus, Prisma } from "../../generated/prisma/client.js";
import { BusinessRuleError, NotFoundError, PermissionError } from "../../lib/errors.js";
import { logger } from "../../lib/logger.js";
import { generateOrderCode, normalizeOrderCode } from "../../utils/codes.js";
import { formatBRL } from "../../utils/money.js";
import { audit } from "../audit/audit.service.js";
import { AuditType, type AuditTypeValue } from "../audit/audit.types.js";
import { redeemCoupon, releaseCoupon } from "../coupons/coupon.service.js";
import { getSettings } from "../settings/settings.service.js";
import { releaseOrderReservations, reserveStock } from "../stock/stock.service.js";
import { assertNotBlocked, ensureUser, type DiscordUserRef } from "../users/user.service.js";
import { assertLicensed } from "../licenses/license-guard.js";
import { resolveCheckoutPayment } from "../payments/integration.js";
import { buildPixPayload } from "../payments/pix-code.js";
import { allowedSources, OPEN_ORDER_STATUSES, RELEASE_STOCK_STATUSES } from "./order-status.js";

export type OrderWithItems = Order & { items: OrderItem[]; user: { discordId: string; username: string } };

const orderInclude = {
  items: { orderBy: { createdAt: "asc" } },
  user: { select: { discordId: true, username: true } },
} as const;

/**
 * Transforma o carrinho em pedido:
 *  1. confere produtos e preços no banco (nunca confia no que veio do Discord);
 *  2. cria o pedido e os itens;
 *  3. reserva o estoque;
 *  4. esvazia o carrinho.
 * Se qualquer passo falhar, NADA é salvo (transação).
 */
export async function checkoutCart(customer: DiscordUserRef): Promise<OrderWithItems> {
  const user = await ensureUser(customer);
  assertNotBlocked(user);
  await assertLicensed("kex");

  const openOrders = await prisma.order.count({
    where: { userId: user.id, status: { in: [...OPEN_ORDER_STATUSES] } },
  });
  if (openOrders >= MAX_OPEN_ORDERS_PER_USER) {
    throw new BusinessRuleError(
      `Você já tem ${openOrders} pedido(s) aguardando pagamento. Conclua ou cancele um deles em "Meus pedidos" antes de criar outro.`,
    );
  }

  const settings = await getSettings();
  const expiresAt = new Date(Date.now() + settings.orderExpirationMinutes * 60_000);
  // PIX manual (chave da loja) ou Mercado Pago (cobrança própria, guardando qual conta gerou).
  const payment = await resolveCheckoutPayment();

  // Em caso raríssimo de código de pedido repetido, tenta de novo.
  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      const order = await prisma.$transaction(async (tx) => {
        // Trava o carrinho da pessoa até o fim da transação: dois cliques ao mesmo tempo liam o mesmo
        // carrinho cheio e cada um criava um pedido (estoque e cupom de "1 por cliente" usados duas
        // vezes). Agora o segundo espera a vez e encontra o carrinho já vazio.
        await tx.$queryRaw`SELECT id FROM carts WHERE user_id = ${user.id} FOR UPDATE`;
        const cart = await tx.cart.findUnique({
          where: { userId: user.id },
          include: { items: { include: { product: { include: { category: true } } }, orderBy: { createdAt: "asc" } } },
        });
        if (!cart || cart.items.length === 0) throw new BusinessRuleError("🛒 Seu carrinho está vazio.");

        for (const item of cart.items) {
          const p = item.product;
          if (!p.active || p.archivedAt || !p.category?.active) {
            throw new BusinessRuleError(`😕 "${p.name}" não está mais disponível. Remova-o do carrinho para continuar.`);
          }
        }

        const lines = cart.items.map((item) => ({
          productId: item.productId,
          productName: item.product.name,
          unitPriceCents: currentPriceCents(item.product),
          quantity: item.quantity,
          totalCents: currentPriceCents(item.product) * item.quantity,
          deliveryType: item.product.deliveryType,
        }));
        const subtotalCents = lines.reduce((sum, l) => sum + l.totalCents, 0);

        // Cupom: validado de novo aqui e contado como usado (na mesma transação).
        const coupon = cart.couponCode
          ? await redeemCoupon(tx, { code: cart.couponCode, userId: user.id, subtotalCents })
          : null;
        const discountCents = coupon?.discountCents ?? 0;

        const created = await tx.order.create({
          data: {
            code: generateOrderCode(),
            userId: user.id,
            customerName: customer.username,
            status: "PENDING",
            subtotalCents,
            discountCents,
            totalCents: subtotalCents - discountCents,
            couponCode: coupon?.code ?? null,
            paymentMethod: payment.paymentMethod,
            paymentIntegrationId: payment.paymentIntegrationId,
            expiresAt,
            items: { create: lines },
          },
          include: { items: true },
        });

        // PIX manual: o pedido guarda o "copia e cola" do momento da compra. Se a loja trocar a
        // chave depois, quem já tem pedido continua pagando o PIX que recebeu.
        if (payment.pix) {
          await tx.order.update({
            where: { id: created.id },
            data: {
              pixCopyPaste: buildPixPayload({
                key: payment.pix.key,
                merchantName: payment.pix.merchantName,
                merchantCity: payment.pix.merchantCity,
                amountCents: created.totalCents,
                txid: created.code,
                description: created.code,
              }),
            },
          });
        }

        for (const item of created.items) {
          await reserveStock(tx, {
            orderId: created.id,
            orderItemId: item.id,
            productId: item.productId,
            quantity: item.quantity,
          });
        }

        await tx.cartItem.deleteMany({ where: { cartId: cart.id } });
        if (cart.couponCode) await tx.cart.update({ where: { id: cart.id }, data: { couponCode: null } });

        return tx.order.findUniqueOrThrow({ where: { id: created.id }, include: orderInclude });
      }, TX_OPTIONS);

      await audit({
        type: AuditType.OrderCreated,
        actorId: customer.discordId,
        targetType: "order",
        targetId: order.id,
        summary: `Pedido ${order.code} criado por ${customer.username} — ${formatBRL(order.totalCents)}${
          order.couponCode ? ` (cupom ${order.couponCode}: -${formatBRL(order.discountCents)})` : ""
        }.`,
        data: {
          code: order.code,
          totalCents: order.totalCents,
          couponCode: order.couponCode,
          items: order.items.map((i) => ({ product: i.productName, quantity: i.quantity })),
        },
      });
      return order;
    } catch (err) {
      if (isUniqueConstraintError(err) && attempt < 3) {
        logger.warn("Código de pedido repetido; tentando novamente.");
        continue;
      }
      throw err;
    }
  }
  throw new Error("Não foi possível gerar um código de pedido único.");
}

/**
 * Muda o status do pedido de forma segura: só altera se o status atual
 * permitir a transição (evita, por exemplo, cancelar um pedido já pago).
 * Para CANCELLED / EXPIRED / FAILED, devolve o estoque na mesma transação.
 */
export async function closeOrder(
  orderId: string,
  to: Extract<OrderStatus, "CANCELLED" | "EXPIRED" | "FAILED">,
  options: { reason: string; actorId: string },
): Promise<boolean> {
  const changed = await prisma.$transaction(async (tx) => {
    const { count } = await tx.order.updateMany({
      where: { id: orderId, status: { in: allowedSources(to) } },
      data: {
        status: to,
        cancelReason: options.reason,
        ...(to === "CANCELLED" ? { cancelledAt: new Date() } : {}),
      },
    });
    if (count === 0) return false;
    if (RELEASE_STOCK_STATUSES.includes(to)) {
      await releaseOrderReservations(tx, orderId, options.reason);
      const { couponCode } = await tx.order.findUniqueOrThrow({ where: { id: orderId }, select: { couponCode: true } });
      if (couponCode) await releaseCoupon(tx, couponCode);
    }
    return true;
  }, TX_OPTIONS);

  if (changed) {
    const order = await prisma.order.findUnique({ where: { id: orderId }, select: { code: true } });
    const types: Record<typeof to, AuditTypeValue> = {
      CANCELLED: AuditType.OrderCancelled,
      EXPIRED: AuditType.OrderExpired,
      FAILED: AuditType.OrderFailed,
    };
    await audit({
      type: types[to],
      actorId: options.actorId,
      targetType: "order",
      targetId: orderId,
      summary: `Pedido ${order?.code ?? orderId}: ${options.reason}`,
    });
  }
  return changed;
}

/**
 * Cancelamento pelo próprio cliente. Só enquanto o pagamento não foi
 * informado: depois do "Já paguei", quem decide é a equipe.
 */
export async function cancelOrderByCustomer(orderId: string, customerDiscordId: string): Promise<OrderWithItems> {
  const order = await getOrderById(orderId);
  if (order.user.discordId !== customerDiscordId) throw new PermissionError("🔒 Este pedido não é seu.");
  if (!canCustomerCancel(order)) {
    throw new BusinessRuleError(
      order.status === "WAITING_PAYMENT"
        ? "Você já informou o pagamento deste pedido. Se precisar cancelar, fale com o suporte."
        : "Este pedido não pode mais ser cancelado. Se precisar de ajuda, fale com o suporte.",
    );
  }
  const changed = await closeOrder(orderId, "CANCELLED", { reason: "Cancelado pelo cliente", actorId: customerDiscordId });
  if (!changed) throw new BusinessRuleError("O status deste pedido mudou. Atualize e tente novamente.");
  return getOrderById(orderId);
}

export async function getOrderById(id: string, db: Db = prisma): Promise<OrderWithItems> {
  const order = await db.order.findUnique({ where: { id }, include: orderInclude });
  if (!order) throw new NotFoundError("Pedido não encontrado.");
  return order;
}

/** Busca por código. Clientes só veem os próprios pedidos; a equipe vê todos. */
export async function getOrderByCodeForViewer(
  code: string,
  viewer: { discordId: string; isStaff: boolean },
): Promise<OrderWithItems> {
  const order = await prisma.order.findUnique({ where: { code: normalizeOrderCode(code) }, include: orderInclude });
  // Mesma mensagem nos dois casos para não revelar se o código existe.
  if (!order || (!viewer.isStaff && order.user.discordId !== viewer.discordId)) {
    throw new NotFoundError("Pedido não encontrado. Confira o código (ex.: PED-7K3F9Q2M).");
  }
  return order;
}

export interface OrderListFilters {
  status?: OrderStatus;
  since?: Date;
  until?: Date;
  /** Nome do cliente (parte) ou ID do Discord. */
  customer?: string;
  /** Código do pedido (parte, sem diferenciar maiúsculas). */
  code?: string;
  coupon?: string;
}

export const ORDER_LIST_PAGE_SIZE = 25;

/** Pedidos da loja com filtros, do mais novo para o mais antigo (painel web). */
export async function listOrders(
  filters: OrderListFilters,
  page = 1,
  db: Db = prisma,
): Promise<{ orders: OrderWithItems[]; hasNext: boolean }> {
  const customer = filters.customer?.trim();
  const where: Prisma.OrderWhereInput = {
    ...(filters.status ? { status: filters.status } : {}),
    ...(filters.since || filters.until ? { createdAt: { ...(filters.since ? { gte: filters.since } : {}), ...(filters.until ? { lt: filters.until } : {}) } } : {}),
    ...(customer
      ? /^\d{17,20}$/.test(customer)
        ? { user: { discordId: customer } }
        : { user: { username: { contains: customer, mode: "insensitive" } } }
      : {}),
    ...(filters.code?.trim() ? { code: { contains: filters.code.trim().toUpperCase() } } : {}),
    ...(filters.coupon?.trim() ? { couponCode: { equals: filters.coupon.trim().toUpperCase() } } : {}),
  };
  const rows = await db.order.findMany({
    where,
    include: orderInclude,
    orderBy: { createdAt: "desc" },
    skip: (Math.max(1, page) - 1) * ORDER_LIST_PAGE_SIZE,
    take: ORDER_LIST_PAGE_SIZE + 1,
  });
  return { orders: rows.slice(0, ORDER_LIST_PAGE_SIZE), hasNext: rows.length > ORDER_LIST_PAGE_SIZE };
}

export async function listOrdersForCustomer(discordId: string): Promise<Order[]> {
  return prisma.order.findMany({
    where: { user: { discordId } },
    orderBy: { createdAt: "desc" },
    take: ORDERS_LIST_LIMIT,
  });
}

export function isOrderOpen(order: Pick<Order, "status">): boolean {
  return OPEN_ORDER_STATUSES.includes(order.status);
}

export function canCustomerCancel(order: Pick<Order, "status">): boolean {
  return order.status === "PENDING";
}
