// Regras puras dos cupons (sem banco): validação, desconto e descrição.
import { COUPON_CODE_MAX, COUPON_CODE_MIN } from "../../config/constants.js";
import { formatBRL } from "../../utils/money.js";

export interface CouponRules {
  code: string;
  type: "PERCENT" | "FIXED";
  value: number;
  minOrderCents: number;
  maxUses: number | null;
  usesCount: number;
  perUserLimit: number | null;
  expiresAt: Date | null;
  active: boolean;
}

/** Códigos em maiúsculas, só letras, números, "-" e "_". Retorna null se inválido. */
export function normalizeCouponCode(input: string): string | null {
  const code = input.trim().toUpperCase();
  const pattern = new RegExp(`^[A-Z0-9_-]{${COUPON_CODE_MIN},${COUPON_CODE_MAX}}$`);
  return pattern.test(code) ? code : null;
}

/**
 * Desconto em centavos. O total nunca fica abaixo de R$ 0,01,
 * porque o PIX não aceita cobrança de valor zero.
 */
export function couponDiscount(coupon: Pick<CouponRules, "type" | "value">, subtotalCents: number): number {
  if (subtotalCents <= 1) return 0;
  const raw = coupon.type === "PERCENT" ? Math.floor((subtotalCents * coupon.value) / 100) : coupon.value;
  return Math.max(0, Math.min(raw, subtotalCents - 1));
}

const DISABLED = "este cupom está desativado";
const EXPIRED = "este cupom expirou";
const EXHAUSTED = "este cupom esgotou";

/**
 * Motivos que dizem só que o cupom "não vale": para quem compra, aparecem iguais a "não existe",
 * para ninguém descobrir códigos chutando (os motivos de limite por cliente e pedido mínimo continuam).
 */
export function isUnavailableCouponProblem(problem: string | null): boolean {
  return problem === DISABLED || problem === EXPIRED || problem === EXHAUSTED;
}

/** Motivo de o cupom não poder ser usado agora, ou null se estiver tudo certo. */
export function couponProblem(
  coupon: CouponRules,
  context: { subtotalCents: number; now: Date; userUses: number },
): string | null {
  if (!coupon.active) return DISABLED;
  if (coupon.expiresAt && coupon.expiresAt.getTime() <= context.now.getTime()) return EXPIRED;
  if (coupon.maxUses !== null && coupon.usesCount >= coupon.maxUses) return EXHAUSTED;
  if (coupon.perUserLimit !== null && context.userUses >= coupon.perUserLimit) {
    return coupon.perUserLimit === 1 ? "você já usou este cupom" : `você já usou este cupom ${coupon.perUserLimit} vezes`;
  }
  if (context.subtotalCents < coupon.minOrderCents) {
    return `vale para compras a partir de ${formatBRL(coupon.minOrderCents)}`;
  }
  return null;
}

/** "10% de desconto" ou "R$ 5,00 de desconto". */
export function describeCoupon(coupon: Pick<CouponRules, "type" | "value">): string {
  return coupon.type === "PERCENT" ? `${coupon.value}% de desconto` : `${formatBRL(coupon.value)} de desconto`;
}
