// Avaliações dos clientes (1 a 5 estrelas), uma por pedido entregue.
import { MAX_REVIEW_COMMENT } from "../../config/constants.js";
import { type Db, isUniqueConstraintError, prisma } from "../../database/client.js";
import type { Review } from "../../generated/prisma/client.js";
import { BusinessRuleError, NotFoundError, PermissionError, ValidationError } from "../../lib/errors.js";
import { audit } from "../audit/audit.service.js";
import { AuditType } from "../audit/audit.types.js";

export type ReviewWithRefs = Review & {
  user: { discordId: string; username: string };
  order: { code: string; items: { productId: string; productName: string; quantity: number }[] };
};

const reviewInclude = {
  user: { select: { discordId: true, username: true } },
  order: { select: { code: true, items: { select: { productId: true, productName: true, quantity: true } } } },
} as const;

export interface RatingSummary {
  average: number | null;
  count: number;
}

/** "★★★★☆" */
export function stars(rating: number): string {
  const full = Math.max(0, Math.min(5, Math.round(rating)));
  return "★".repeat(full) + "☆".repeat(5 - full);
}

/** "4,8" */
export function formatRating(average: number): string {
  return average.toLocaleString("pt-BR", { minimumFractionDigits: 1, maximumFractionDigits: 1 });
}

export async function createReview(
  orderId: string,
  customerDiscordId: string,
  input: { rating: number; comment: string | null },
): Promise<ReviewWithRefs> {
  if (!Number.isInteger(input.rating) || input.rating < 1 || input.rating > 5) {
    throw new ValidationError("A nota deve ser de 1 a 5 estrelas.");
  }
  const order = await prisma.order.findUnique({
    where: { id: orderId },
    select: { id: true, code: true, status: true, userId: true, user: { select: { discordId: true } } },
  });
  if (!order) throw new NotFoundError("Pedido não encontrado.");
  if (order.user.discordId !== customerDiscordId) throw new PermissionError("🔒 Este pedido não é seu.");
  if (order.status !== "DELIVERED" && order.status !== "PAID") {
    throw new BusinessRuleError("Você pode avaliar o pedido depois que ele for entregue.");
  }

  try {
    const review = await prisma.review.create({
      data: {
        orderId,
        userId: order.userId,
        rating: input.rating,
        comment: input.comment?.trim().slice(0, MAX_REVIEW_COMMENT) || null,
      },
      include: reviewInclude,
    });
    await audit({
      type: AuditType.ReviewCreated,
      actorId: customerDiscordId,
      targetType: "review",
      targetId: review.id,
      summary: `${review.user.username} avaliou o pedido ${order.code} com ${review.rating} estrela(s).`,
    });
    return review;
  } catch (err) {
    if (isUniqueConstraintError(err)) throw new BusinessRuleError("Você já avaliou este pedido. Obrigado! 💚");
    throw err;
  }
}

export async function hasReview(orderId: string): Promise<boolean> {
  return (await prisma.review.count({ where: { orderId } })) > 0;
}

export async function setReviewMessage(reviewId: string, messageId: string): Promise<void> {
  await prisma.review.update({ where: { id: reviewId }, data: { messageId } });
}

export async function hideReview(reviewId: string, staffDiscordId: string): Promise<ReviewWithRefs> {
  const { count } = await prisma.review.updateMany({ where: { id: reviewId, hidden: false }, data: { hidden: true } });
  const review = await prisma.review.findUnique({ where: { id: reviewId }, include: reviewInclude });
  if (!review) throw new NotFoundError("Avaliação não encontrada.");
  if (count === 0) throw new BusinessRuleError("Esta avaliação já está oculta.");
  await audit({
    type: AuditType.ReviewHidden,
    actorId: staffDiscordId,
    targetType: "review",
    targetId: reviewId,
    summary: `Avaliação de ${review.user.username} (pedido ${review.order.code}) ocultada.`,
  });
  return review;
}

/** Média geral da loja (avaliações visíveis). */
export async function getStoreRating(db: Db = prisma): Promise<RatingSummary> {
  const agg = await db.review.aggregate({ where: { hidden: false }, _avg: { rating: true }, _count: { _all: true } });
  return { average: agg._avg.rating, count: agg._count._all };
}

const REVIEW_PAGE_SIZE = 25;

/** Avaliações da loja (painel web), da mais nova para a mais antiga. */
export async function listReviews(filter: "visible" | "hidden" | "all", page = 1, db: Db = prisma) {
  const rows = await db.review.findMany({
    where: filter === "all" ? {} : { hidden: filter === "hidden" },
    include: { user: { select: { discordId: true, username: true } }, order: { select: { id: true, code: true } } },
    orderBy: { createdAt: "desc" },
    skip: (Math.max(1, page) - 1) * REVIEW_PAGE_SIZE,
    take: REVIEW_PAGE_SIZE + 1,
  });
  return { reviews: rows.slice(0, REVIEW_PAGE_SIZE), hasNext: rows.length > REVIEW_PAGE_SIZE };
}

/** Média por produto: considera as avaliações dos pedidos que tinham o produto. */
export async function getProductRatings(productIds: string[]): Promise<Map<string, RatingSummary>> {
  const result = new Map<string, RatingSummary>();
  if (productIds.length === 0) return result;
  const reviews = await prisma.review.findMany({
    where: { hidden: false, order: { items: { some: { productId: { in: productIds } } } } },
    select: { rating: true, order: { select: { items: { select: { productId: true } } } } },
  });
  for (const id of productIds) {
    const ratings = reviews.filter((r) => r.order.items.some((i) => i.productId === id)).map((r) => r.rating);
    result.set(id, {
      average: ratings.length > 0 ? ratings.reduce((a, b) => a + b, 0) / ratings.length : null,
      count: ratings.length,
    });
  }
  return result;
}
