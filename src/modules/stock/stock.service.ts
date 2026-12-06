// Controle de estoque: ajustes, reservas, devoluções e baixas.
//
// Regra principal: o estoque é RESERVADO quando o pedido é criado e
// DEVOLVIDO automaticamente se o pedido expirar, for cancelado ou falhar.
// Tudo acontece dentro de transações para nunca vender além do estoque.
import { MAX_KEY_LENGTH, MAX_KEYS_PER_BATCH } from "../../config/constants.js";
import { type Db, prisma, type Tx, TX_OPTIONS } from "../../database/client.js";
import { Prisma } from "../../generated/prisma/client.js";
import { BusinessRuleError, ValidationError } from "../../lib/errors.js";
import { audit } from "../audit/audit.service.js";
import { AuditType } from "../audit/audit.types.js";
import { getProductOrThrow } from "../products/product.service.js";
import { validateStockCount } from "../products/product.validation.js";

export class OutOfStockError extends BusinessRuleError {
  constructor(productName: string, available: number) {
    super(
      available > 0
        ? `😕 "${productName}" tem apenas ${available} unidade(s) disponível(is) agora. Ajuste a quantidade no carrinho.`
        : `😕 "${productName}" acabou de esgotar. Remova-o do carrinho para continuar.`,
    );
  }
}

/** Chaves/códigos de um produto (o conteúdo é segredo: o painel mostra mascarado). */
export function listStockItems(productId: string, db: Db = prisma, take = 200) {
  return db.stockItem.findMany({
    where: { productId },
    select: { id: true, content: true, status: true, createdAt: true, soldAt: true },
    orderBy: [{ status: "asc" }, { createdAt: "desc" }],
    take,
  });
}

/** Histórico de entradas e saídas do estoque de um produto (mais recente primeiro). */
export function listStockMovements(productId: string, db: Db = prisma, take = 50) {
  return db.stockMovement.findMany({ where: { productId }, orderBy: { createdAt: "desc" }, take });
}

// ---------------------------------------------------------------------
// Ajustes feitos por administradores
// ---------------------------------------------------------------------

/** Define as unidades DISPONÍVEIS de um produto com estoque por contador. */
export async function setCounterStock(productId: string, count: number, actorId: string): Promise<number> {
  const product = await getProductOrThrow(productId);
  if (product.stockMode !== "COUNTER") {
    throw new ValidationError("Este produto não usa estoque por contador.");
  }
  const newCount = validateStockCount(count);

  await prisma.$transaction(async (tx) => {
    const current = await tx.product.findUniqueOrThrow({ where: { id: productId }, select: { stockCount: true } });
    await tx.product.update({ where: { id: productId }, data: { stockCount: newCount } });
    await tx.stockMovement.create({
      data: { productId, type: "ADJUST", quantity: newCount - current.stockCount, reason: "Ajuste manual", actorId },
    });
  }, TX_OPTIONS);

  await audit({
    type: AuditType.StockAdjusted,
    actorId,
    targetType: "product",
    targetId: productId,
    summary: `Estoque de "${product.name}" definido para ${newCount} unidade(s).`,
    data: { previous: product.stockCount, next: newCount },
  });
  return newCount;
}

/** Adiciona chaves/códigos (uma por linha). Ignora linhas vazias e repetidas. */
export async function addStockItems(
  productId: string,
  rawText: string,
  actorId: string,
): Promise<{ added: number; ignored: number }> {
  const product = await getProductOrThrow(productId);
  if (product.stockMode !== "ITEMS") throw new ValidationError("Este produto não usa a lista de chaves/códigos.");

  const lines = rawText.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  if (lines.length === 0) throw new ValidationError("Nenhuma chave encontrada. Coloque uma chave por linha.");
  if (lines.length > MAX_KEYS_PER_BATCH) throw new ValidationError(`Envie no máximo ${MAX_KEYS_PER_BATCH} chaves por vez.`);
  if (lines.some((l) => l.length > MAX_KEY_LENGTH)) {
    throw new ValidationError(`Cada chave pode ter no máximo ${MAX_KEY_LENGTH} caracteres.`);
  }

  const unique = [...new Set(lines)];
  const added = await prisma.$transaction(async (tx) => {
    const { count } = await tx.stockItem.createMany({
      data: unique.map((content) => ({ productId, content })),
      skipDuplicates: true,
    });
    if (count > 0) {
      await tx.stockMovement.create({
        data: { productId, type: "RESTOCK", quantity: count, reason: "Chaves adicionadas", actorId },
      });
    }
    return count;
  }, TX_OPTIONS);

  await audit({
    type: AuditType.StockItemsAdded,
    actorId,
    targetType: "product",
    targetId: productId,
    summary: `${added} chave(s) adicionada(s) ao produto "${product.name}".`,
    data: { added, ignored: lines.length - added },
  });
  return { added, ignored: lines.length - added };
}

export async function getStockSummary(
  productId: string,
  db: Db = prisma,
): Promise<{ mode: string; available: number | null; reserved: number; sold: number }> {
  const product = await getProductOrThrow(productId, db);

  const reservedAgg = await db.stockReservation.aggregate({
    where: { productId, status: "ACTIVE" },
    _sum: { quantity: true },
  });
  const soldAgg = await db.stockReservation.aggregate({
    where: { productId, status: "CONSUMED" },
    _sum: { quantity: true },
  });

  let available: number | null = null;
  if (product.stockMode === "COUNTER") available = product.stockCount;
  if (product.stockMode === "ITEMS") {
    available = await db.stockItem.count({ where: { productId, status: "AVAILABLE" } });
  }

  return {
    mode: product.stockMode,
    available,
    reserved: reservedAgg._sum.quantity ?? 0,
    sold: soldAgg._sum.quantity ?? 0,
  };
}

// ---------------------------------------------------------------------
// Reservas (usadas pelo serviço de pedidos, sempre dentro de transação)
// ---------------------------------------------------------------------

interface ReserveInput {
  orderId: string;
  orderItemId: string;
  productId: string;
  quantity: number;
}

/** Reserva estoque para um item de pedido. Lança OutOfStockError se não houver. */
export async function reserveStock(tx: Tx, input: ReserveInput): Promise<void> {
  const product = await tx.product.findUniqueOrThrow({
    where: { id: input.productId },
    select: { id: true, name: true, stockMode: true },
  });

  // Estoque ilimitado: nada a reservar.
  if (product.stockMode === "UNLIMITED") return;

  const reservation = await tx.stockReservation.create({
    data: { orderItemId: input.orderItemId, productId: input.productId, quantity: input.quantity },
  });

  if (product.stockMode === "COUNTER") {
    // Um único UPDATE com condição: impossível ficar negativo, mesmo com compras simultâneas.
    const { count } = await tx.product.updateMany({
      where: { id: product.id, stockCount: { gte: input.quantity } },
      data: { stockCount: { decrement: input.quantity } },
    });
    if (count === 0) {
      const current = await tx.product.findUniqueOrThrow({ where: { id: product.id }, select: { stockCount: true } });
      throw new OutOfStockError(product.name, current.stockCount);
    }
  } else {
    // ITEMS: trava e reserva N chaves livres. SKIP LOCKED evita que dois
    // pedidos simultâneos peguem a mesma chave.
    const rows = await tx.$queryRaw<{ id: string }[]>(Prisma.sql`
      UPDATE "stock_items"
         SET "status" = 'RESERVED', "reservation_id" = ${reservation.id}, "reserved_at" = NOW()
       WHERE "id" IN (
         SELECT "id" FROM "stock_items"
          WHERE "product_id" = ${product.id} AND "status" = 'AVAILABLE'
          ORDER BY "created_at" ASC, "id" ASC
          LIMIT ${input.quantity}
          FOR UPDATE SKIP LOCKED
       )
      RETURNING "id"`);
    if (rows.length < input.quantity) {
      throw new OutOfStockError(product.name, rows.length);
    }
  }

  await tx.stockMovement.create({
    data: {
      productId: product.id,
      type: "RESERVE",
      quantity: -input.quantity,
      reason: "Reserva para pedido",
      actorId: "system",
      orderId: input.orderId,
    },
  });
}

/**
 * Devolve ao estoque TODAS as reservas ativas de um pedido.
 * É a função única usada quando um pedido expira, é cancelado ou falha.
 * Pode ser chamada mais de uma vez sem efeito duplicado.
 */
export async function releaseOrderReservations(tx: Tx, orderId: string, reason: string): Promise<number> {
  const reservations = await tx.stockReservation.findMany({
    where: { status: "ACTIVE", orderItem: { orderId } },
    include: { product: { select: { stockMode: true } } },
  });

  let released = 0;
  for (const reservation of reservations) {
    // Troca o status primeiro, só se ainda estiver ACTIVE: garante que
    // duas execuções simultâneas não devolvam o mesmo estoque duas vezes.
    const { count } = await tx.stockReservation.updateMany({
      where: { id: reservation.id, status: "ACTIVE" },
      data: { status: "RELEASED", releasedAt: new Date() },
    });
    if (count === 0) continue;

    if (reservation.product.stockMode === "COUNTER") {
      await tx.product.update({
        where: { id: reservation.productId },
        data: { stockCount: { increment: reservation.quantity } },
      });
    } else if (reservation.product.stockMode === "ITEMS") {
      await tx.stockItem.updateMany({
        where: { reservationId: reservation.id, status: "RESERVED" },
        data: { status: "AVAILABLE", reservationId: null, reservedAt: null },
      });
    }

    await tx.stockMovement.create({
      data: {
        productId: reservation.productId,
        type: "RELEASE",
        quantity: reservation.quantity,
        reason,
        actorId: "system",
        orderId,
      },
    });
    released += reservation.quantity;
  }
  return released;
}

/**
 * Transforma as reservas de um pedido PAGO em venda definitiva.
 * Retorna as chaves (para produtos por chave) agrupadas por item do pedido.
 * Usada pelo fluxo de pagamento (Pacote 2).
 */
export async function consumeOrderReservations(tx: Tx, orderId: string): Promise<Map<string, string[]>> {
  const reservations = await tx.stockReservation.findMany({
    where: { status: "ACTIVE", orderItem: { orderId } },
  });
  const keysByOrderItem = new Map<string, string[]>();
  const now = new Date();

  for (const reservation of reservations) {
    const { count } = await tx.stockReservation.updateMany({
      where: { id: reservation.id, status: "ACTIVE" },
      data: { status: "CONSUMED", consumedAt: now },
    });
    if (count === 0) continue;

    const items = await tx.stockItem.findMany({
      where: { reservationId: reservation.id, status: "RESERVED" },
      select: { id: true, content: true },
      orderBy: { createdAt: "asc" },
    });
    if (items.length > 0) {
      await tx.stockItem.updateMany({
        where: { id: { in: items.map((i) => i.id) } },
        data: { status: "SOLD", soldAt: now },
      });
      keysByOrderItem.set(reservation.orderItemId, items.map((i) => i.content));
    }

    await tx.stockMovement.create({
      data: {
        productId: reservation.productId,
        type: "SALE",
        quantity: 0, // o estoque disponível já tinha diminuído na reserva
        reason: "Venda confirmada",
        actorId: "system",
        orderId,
      },
    });
  }
  return keysByOrderItem;
}

/**
 * Reserva de novo o estoque de um pedido que tinha sido devolvido (expirado,
 * cancelado ou com falha), para a equipe recuperar um pedido que foi pago.
 * Reaproveita a reserva antiga de cada item. Lança erro se faltar estoque.
 */
export async function reacquireOrderReservations(tx: Tx, orderId: string): Promise<void> {
  const items = await tx.orderItem.findMany({
    where: { orderId },
    include: { product: { select: { id: true, name: true, stockMode: true } }, reservation: true },
  });

  for (const item of items) {
    const product = item.product;
    if (product.stockMode === "UNLIMITED") continue;
    if (item.reservation?.status === "ACTIVE") continue;

    if (product.stockMode === "COUNTER") {
      const { count } = await tx.product.updateMany({
        where: { id: product.id, stockCount: { gte: item.quantity } },
        data: { stockCount: { decrement: item.quantity } },
      });
      if (count === 0) {
        const current = await tx.product.findUniqueOrThrow({ where: { id: product.id }, select: { stockCount: true } });
        throw new BusinessRuleError(
          `Não há estoque para recuperar "${product.name}": restam ${current.stockCount} e o pedido precisa de ${item.quantity}. ` +
            "Ajuste o estoque com /admin estoque definir e tente de novo.",
        );
      }
    }

    const reservation = item.reservation
      ? await tx.stockReservation.update({
          where: { id: item.reservation.id },
          data: { status: "ACTIVE", releasedAt: null },
        })
      : await tx.stockReservation.create({
          data: { orderItemId: item.id, productId: product.id, quantity: item.quantity },
        });

    if (product.stockMode === "ITEMS") {
      const rows = await tx.$queryRaw<{ id: string }[]>(Prisma.sql`
        UPDATE "stock_items"
           SET "status" = 'RESERVED', "reservation_id" = ${reservation.id}, "reserved_at" = NOW()
         WHERE "id" IN (
           SELECT "id" FROM "stock_items"
            WHERE "product_id" = ${product.id} AND "status" = 'AVAILABLE'
            ORDER BY "created_at" ASC, "id" ASC
            LIMIT ${item.quantity}
            FOR UPDATE SKIP LOCKED
         )
        RETURNING "id"`);
      if (rows.length < item.quantity) {
        throw new BusinessRuleError(
          `Não há chaves suficientes para recuperar "${product.name}" (${rows.length} de ${item.quantity}). ` +
            "Adicione chaves com /admin estoque chaves e tente de novo.",
        );
      }
    }

    await tx.stockMovement.create({
      data: {
        productId: product.id,
        type: "RESERVE",
        quantity: -item.quantity,
        reason: "Pedido recuperado pela equipe",
        actorId: "system",
        orderId,
      },
    });
  }
}

/** Motivo gravado no movimento de estoque quando um reembolso devolve as unidades. */
export const REFUND_RESTOCK_REASON = "Reembolso (devolvido ao estoque)";

/**
 * Reembolso com devolução ao estoque: só produtos de quantidade fixa voltam.
 * Chaves já entregues nunca voltam (o cliente já as viu).
 */
export async function restockRefundedOrder(tx: Tx, orderId: string, actorId: string): Promise<number> {
  const items = await tx.orderItem.findMany({
    where: { orderId },
    include: { product: { select: { id: true, stockMode: true } } },
  });
  let restocked = 0;
  for (const item of items) {
    if (item.product.stockMode !== "COUNTER") continue;
    await tx.product.update({ where: { id: item.productId }, data: { stockCount: { increment: item.quantity } } });
    await tx.stockMovement.create({
      data: {
        productId: item.productId,
        type: "ADJUST",
        quantity: item.quantity,
        reason: REFUND_RESTOCK_REASON,
        actorId,
        orderId,
      },
    });
    restocked += item.quantity;
  }
  return restocked;
}

/** Produtos (entre os informados) com estoque baixo ou esgotado. */
export async function findLowStock(
  productIds: string[],
  threshold: number,
): Promise<{ id: string; name: string; available: number }[]> {
  if (productIds.length === 0) return [];
  const products = await prisma.product.findMany({
    where: { id: { in: productIds }, stockMode: { not: "UNLIMITED" }, archivedAt: null },
    select: { id: true, name: true, stockMode: true, stockCount: true },
  });
  const result: { id: string; name: string; available: number }[] = [];
  for (const product of products) {
    const available =
      product.stockMode === "COUNTER"
        ? product.stockCount
        : await prisma.stockItem.count({ where: { productId: product.id, status: "AVAILABLE" } });
    if (available <= threshold) result.push({ id: product.id, name: product.name, available });
  }
  return result;
}
