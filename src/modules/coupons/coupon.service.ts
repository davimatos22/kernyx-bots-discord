// Cupons de desconto: cadastro (administração), aplicação no carrinho
// e uso definitivo ao finalizar a compra.
import { MAX_COUPON_DAYS } from "../../config/constants.js";
import { isUniqueConstraintError, prisma, type Db, type Tx } from "../../database/client.js";
import type { Coupon, CouponType } from "../../generated/prisma/client.js";
import { BusinessRuleError, NotFoundError, ValidationError } from "../../lib/errors.js";
import { formatBRL } from "../../utils/money.js";
import { audit } from "../audit/audit.service.js";
import { AuditType } from "../audit/audit.types.js";
import { couponDiscount, couponProblem, describeCoupon, normalizeCouponCode } from "./coupon.rules.js";

/** Status de pedido em que o cupom conta como "usado". */
const USED_ORDER_STATUSES = ["PENDING", "WAITING_PAYMENT", "PAID", "DELIVERED"] as const;

interface CreateCouponInput {
  code: string;
  type: CouponType;
  value: number;
  minOrderCents?: number;
  maxUses?: number | null;
  perUserLimit?: number | null;
  validDays?: number | null;
}

export function readCouponCode(input: string): string {
  const code = normalizeCouponCode(input);
  if (!code) throw new ValidationError("🎟️ Esse código não é válido: use de 3 a 20 letras, números, - ou _ (ex.: BEMVINDO10).");
  return code;
}

export async function createCoupon(input: CreateCouponInput, actorId: string): Promise<Coupon> {
  const code = readCouponCode(input.code);
  if (input.type === "PERCENT" && (!Number.isInteger(input.value) || input.value < 1 || input.value > 100)) {
    throw new ValidationError("A porcentagem deve ser um número inteiro de 1 a 100.");
  }
  if (input.type === "FIXED" && (!Number.isInteger(input.value) || input.value < 1)) {
    throw new ValidationError("O valor do desconto deve ser maior que zero.");
  }
  if (input.validDays !== undefined && input.validDays !== null && (input.validDays < 1 || input.validDays > MAX_COUPON_DAYS)) {
    throw new ValidationError(`A validade deve ser de 1 a ${MAX_COUPON_DAYS} dias.`);
  }

  try {
    const coupon = await prisma.coupon.create({
      data: {
        code,
        type: input.type,
        value: input.value,
        minOrderCents: input.minOrderCents ?? 0,
        maxUses: input.maxUses ?? null,
        perUserLimit: input.perUserLimit === undefined ? 1 : input.perUserLimit,
        expiresAt: input.validDays ? new Date(Date.now() + input.validDays * 86_400_000) : null,
        createdBy: actorId,
      },
    });
    await audit({
      type: AuditType.CouponCreated,
      actorId,
      targetType: "coupon",
      targetId: coupon.id,
      summary: `Cupom ${coupon.code} criado — ${describeCoupon(coupon)}.`,
    });
    return coupon;
  } catch (err) {
    if (isUniqueConstraintError(err)) throw new ValidationError(`Já existe um cupom com o código ${code}.`);
    throw err;
  }
}

async function getCouponOrThrow(codeOrId: string, db: Db = prisma): Promise<Coupon> {
  const code = normalizeCouponCode(codeOrId);
  const coupon = await db.coupon.findFirst({ where: { OR: [{ id: codeOrId }, ...(code ? [{ code }] : [])] } });
  if (!coupon) throw new NotFoundError("Cupom não encontrado.");
  return coupon;
}

export async function listCoupons(db: Db = prisma, take = 50): Promise<Coupon[]> {
  return db.coupon.findMany({ orderBy: [{ active: "desc" }, { createdAt: "desc" }], take });
}

export async function searchCoupons(query: string): Promise<Coupon[]> {
  return prisma.coupon.findMany({
    where: query ? { code: { contains: query.toUpperCase() } } : {},
    orderBy: [{ active: "desc" }, { code: "asc" }],
    take: 25,
  });
}

export async function setCouponActive(codeOrId: string, active: boolean, actorId: string): Promise<Coupon> {
  const current = await getCouponOrThrow(codeOrId);
  const coupon = await prisma.coupon.update({ where: { id: current.id }, data: { active } });
  await audit({
    type: AuditType.CouponUpdated,
    actorId,
    targetType: "coupon",
    targetId: coupon.id,
    summary: `Cupom ${coupon.code} ${active ? "ativado" : "desativado"}.`,
  });
  return coupon;
}

/** Remove o cupom. Pedidos antigos continuam mostrando o código usado. */
export async function deleteCoupon(codeOrId: string, actorId: string): Promise<Coupon> {
  const coupon = await getCouponOrThrow(codeOrId);
  await prisma.$transaction([
    prisma.cart.updateMany({ where: { couponCode: coupon.code }, data: { couponCode: null } }),
    prisma.coupon.delete({ where: { id: coupon.id } }),
  ]);
  await audit({
    type: AuditType.CouponDeleted,
    actorId,
    targetType: "coupon",
    targetId: coupon.id,
    summary: `Cupom ${coupon.code} removido.`,
  });
  return coupon;
}

async function userUses(db: Db, couponCode: string, userId: string): Promise<number> {
  return db.order.count({ where: { userId, couponCode, status: { in: [...USED_ORDER_STATUSES] } } });
}

export interface CouponEvaluation {
  code: string;
  exists: boolean;
  label: string;
  discountCents: number;
  /** Motivo de não valer agora (ou null). */
  problem: string | null;
}

/** Avalia um cupom para um carrinho, sem gravar nada. */
export async function evaluateCoupon(code: string, userId: string, subtotalCents: number): Promise<CouponEvaluation> {
  const coupon = await prisma.coupon.findUnique({ where: { code } });
  if (!coupon) return { code, exists: false, label: "cupom", discountCents: 0, problem: "este cupom não existe mais" };
  const problem = couponProblem(coupon, { subtotalCents, now: new Date(), userUses: await userUses(prisma, code, userId) });
  return {
    code,
    exists: true,
    label: describeCoupon(coupon),
    discountCents: problem ? 0 : couponDiscount(coupon, subtotalCents),
    problem,
  };
}

/**
 * Usa o cupom dentro da transação do pedido: valida de novo e soma 1 uso
 * (com condição, para nunca passar do limite mesmo com compras simultâneas).
 */
export async function redeemCoupon(
  tx: Tx,
  input: { code: string; userId: string; subtotalCents: number },
): Promise<{ code: string; discountCents: number }> {
  const coupon = await tx.coupon.findUnique({ where: { code: input.code } });
  if (!coupon) throw new BusinessRuleError(`🎟️ O cupom ${input.code} não existe mais. Remova-o do carrinho para continuar.`);

  const problem = couponProblem(coupon, {
    subtotalCents: input.subtotalCents,
    now: new Date(),
    userUses: await userUses(tx, coupon.code, input.userId),
  });
  if (problem) throw new BusinessRuleError(`🎟️ Cupom ${coupon.code}: ${problem}. Remova-o do carrinho para continuar.`);

  const { count } = await tx.coupon.updateMany({
    where: { id: coupon.id, ...(coupon.maxUses !== null ? { usesCount: { lt: coupon.maxUses } } : {}) },
    data: { usesCount: { increment: 1 } },
  });
  if (count === 0) throw new BusinessRuleError(`🎟️ O cupom ${coupon.code} acabou de esgotar.`);

  return { code: coupon.code, discountCents: couponDiscount(coupon, input.subtotalCents) };
}

/** Devolve o uso do cupom quando o pedido é cancelado, expira ou falha. */
export async function releaseCoupon(tx: Tx, code: string): Promise<void> {
  await tx.coupon.updateMany({ where: { code, usesCount: { gt: 0 } }, data: { usesCount: { decrement: 1 } } });
}

/** Linha de resumo usada nas listas de administração. */
export function couponSummary(coupon: Coupon): string {
  const uses = coupon.maxUses === null ? `${coupon.usesCount} usos` : `${coupon.usesCount}/${coupon.maxUses} usos`;
  const extras = [
    coupon.minOrderCents > 0 ? `mín. ${formatBRL(coupon.minOrderCents)}` : null,
    coupon.perUserLimit === null ? "ilimitado por cliente" : `${coupon.perUserLimit}x por cliente`,
  ].filter(Boolean);
  return `${describeCoupon(coupon)} · ${uses} · ${extras.join(" · ")}`;
}
