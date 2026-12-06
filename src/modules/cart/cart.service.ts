// Carrinho de compras. Guarda apenas produto + quantidade:
// preços e estoque são sempre conferidos de novo no servidor.
import { MAX_CART_ITEMS, MAX_QTY_PER_ITEM } from "../../config/constants.js";
import { currentPriceCents } from "../products/pricing.js";
import { isUniqueConstraintError, prisma } from "../../database/client.js";
import type { Product } from "../../generated/prisma/client.js";
import { BusinessRuleError, ValidationError } from "../../lib/errors.js";
import { evaluateCoupon, readCouponCode, type CouponEvaluation } from "../coupons/coupon.service.js";
import { isUnavailableCouponProblem } from "../coupons/coupon.rules.js";
import { availabilityOf, getAvailability, getProductAvailability, getShopProductOrThrow } from "../products/product.service.js";
import { ensureUser, type DiscordUserRef } from "../users/user.service.js";

export interface CartLine {
  productId: string;
  name: string;
  quantity: number;
  unitPriceCents: number;
  lineTotalCents: number;
  /** null = ilimitado */
  available: number | null;
  /** Motivo de o item não poder ser comprado agora (ou null se estiver ok). */
  problem: string | null;
}

export interface CartView {
  lines: CartLine[];
  subtotalCents: number;
  /** Cupom escolhido (com desconto já calculado), ou null. */
  coupon: CouponEvaluation | null;
  /** Subtotal menos o desconto do cupom. */
  totalCents: number;
  totalQuantity: number;
  hasProblems: boolean;
}

function assertQuantity(quantity: number): void {
  if (!Number.isInteger(quantity) || quantity < 1 || quantity > MAX_QTY_PER_ITEM) {
    throw new ValidationError(`A quantidade deve ser um número de 1 a ${MAX_QTY_PER_ITEM}.`);
  }
}

const CART_SELECT = { id: true, userId: true, couponCode: true } as const;

/**
 * Carrinho da pessoa (cria na primeira vez). Quase sempre ele já existe: uma leitura só. (O upsert sem
 * nada para atualizar virava uma transação de 5 idas ao banco em todo clique de carrinho.)
 */
async function getOrCreateCart(user: DiscordUserRef): Promise<{ id: string; userId: string; couponCode: string | null }> {
  const dbUser = await ensureUser(user);
  const existing = await prisma.cart.findUnique({ where: { userId: dbUser.id }, select: CART_SELECT });
  if (existing) return existing;
  try {
    return await prisma.cart.create({ data: { userId: dbUser.id }, select: CART_SELECT });
  } catch (err) {
    // Dois cliques ao mesmo tempo: o outro criou primeiro; vale o dele.
    if (!isUniqueConstraintError(err)) throw err;
    return prisma.cart.findUniqueOrThrow({ where: { userId: dbUser.id }, select: CART_SELECT });
  }
}

async function getOrCreateCartId(user: DiscordUserRef): Promise<string> {
  return (await getOrCreateCart(user)).id;
}

async function assertAvailable(product: Pick<Product, "id" | "name" | "stockMode" | "stockCount">, quantity: number) {
  const available = await getProductAvailability(product);
  if (available !== null && quantity > available) {
    throw new BusinessRuleError(
      available > 0
        ? `😕 Temos apenas ${available} unidade(s) de "${product.name}" disponível(is) no momento.`
        : `😕 "${product.name}" está esgotado no momento.`,
    );
  }
}

/** Soma `quantity` ao que já existe no carrinho. Retorna o nome do produto. */
export async function addToCart(user: DiscordUserRef, productId: string, quantity: number): Promise<string> {
  assertQuantity(quantity);
  const product = await getShopProductOrThrow(productId);
  const cartId = await getOrCreateCartId(user);

  const existing = await prisma.cartItem.findUnique({ where: { cartId_productId: { cartId, productId } } });
  const newQuantity = (existing?.quantity ?? 0) + quantity;
  if (newQuantity > MAX_QTY_PER_ITEM) {
    throw new ValidationError(`Você pode levar no máximo ${MAX_QTY_PER_ITEM} unidades de um mesmo produto por pedido.`);
  }
  if (!existing) {
    const distinct = await prisma.cartItem.count({ where: { cartId } });
    if (distinct >= MAX_CART_ITEMS) {
      throw new BusinessRuleError(`Seu carrinho já tem ${MAX_CART_ITEMS} produtos diferentes. Finalize a compra ou remova algum item.`);
    }
  }
  await assertAvailable(product, newQuantity);

  await prisma.cartItem.upsert({
    where: { cartId_productId: { cartId, productId } },
    create: { cartId, productId, quantity: newQuantity },
    update: { quantity: newQuantity },
  });
  return product.name;
}

/** Define a quantidade exata. 0 remove o item. */
export async function setCartQuantity(user: DiscordUserRef, productId: string, quantity: number): Promise<void> {
  if (quantity === 0) return removeFromCart(user, productId);
  assertQuantity(quantity);
  const cartId = await getOrCreateCartId(user);
  const existing = await prisma.cartItem.findUnique({ where: { cartId_productId: { cartId, productId } } });
  if (!existing) {
    await addToCart(user, productId, quantity);
    return;
  }
  const product = await getShopProductOrThrow(productId);
  await assertAvailable(product, quantity);
  await prisma.cartItem.update({ where: { id: existing.id }, data: { quantity } });
}

export async function changeCartQuantity(user: DiscordUserRef, productId: string, delta: number): Promise<void> {
  const cartId = await getOrCreateCartId(user);
  const existing = await prisma.cartItem.findUnique({ where: { cartId_productId: { cartId, productId } } });
  if (!existing) throw new ValidationError("Este produto não está mais no seu carrinho.");
  await setCartQuantity(user, productId, Math.max(0, existing.quantity + delta));
}

export async function removeFromCart(user: DiscordUserRef, productId: string): Promise<void> {
  const cartId = await getOrCreateCartId(user);
  await prisma.cartItem.deleteMany({ where: { cartId, productId } });
}

export async function clearCart(user: DiscordUserRef): Promise<void> {
  const cartId = await getOrCreateCartId(user);
  await prisma.$transaction([
    prisma.cartItem.deleteMany({ where: { cartId } }),
    prisma.cart.update({ where: { id: cartId }, data: { couponCode: null } }),
  ]);
}

/** Códigos de cupom errados por pessoa (últimos 10 minutos): freia quem chuta códigos. */
const COUPON_GUESS_WINDOW_MS = 10 * 60_000;
const COUPON_GUESS_LIMIT = 5;
const couponMisses = new Map<string, number[]>();

function recentMisses(discordId: string, now: number): number[] {
  // Quem errou uma vez e nunca voltou não fica para sempre na memória.
  if (couponMisses.size > 1_000) {
    for (const [id, times] of couponMisses) if (times.every((at) => now - at >= COUPON_GUESS_WINDOW_MS)) couponMisses.delete(id);
  }
  const misses = (couponMisses.get(discordId) ?? []).filter((at) => now - at < COUPON_GUESS_WINDOW_MS);
  if (misses.length > 0) couponMisses.set(discordId, misses);
  else couponMisses.delete(discordId);
  return misses;
}

/** Aplica um cupom ao carrinho. Lança erro com o motivo se ele não valer agora. */
export async function applyCouponToCart(user: DiscordUserRef, rawCode: string): Promise<CouponEvaluation> {
  const code = readCouponCode(rawCode);
  const now = Date.now();
  if (recentMisses(user.discordId, now).length >= COUPON_GUESS_LIMIT) {
    throw new BusinessRuleError("⏳ Muitas tentativas de cupom. Espera uns minutos e tenta de novo.");
  }
  const cart = await getOrCreateCart(user);
  const view = await getCartView(user);
  if (view.lines.length === 0) throw new BusinessRuleError("🛒 Adicione produtos ao carrinho antes de usar um cupom.");

  const evaluation = await evaluateCoupon(code, cart.userId, view.subtotalCents);
  if (!evaluation.exists || isUnavailableCouponProblem(evaluation.problem)) {
    couponMisses.set(user.discordId, [...recentMisses(user.discordId, now), now]);
    throw new BusinessRuleError(`🎟️ O cupom **${code}** não existe ou não vale mais. Confira se digitou certo.`);
  }
  if (evaluation.problem) throw new BusinessRuleError(`🎟️ O cupom **${code}** não pode ser usado: ${evaluation.problem}.`);

  await prisma.cart.update({ where: { id: cart.id }, data: { couponCode: code } });
  return evaluation;
}

export async function removeCouponFromCart(user: DiscordUserRef): Promise<void> {
  const cartId = await getOrCreateCartId(user);
  await prisma.cart.update({ where: { id: cartId }, data: { couponCode: null } });
}

/** Monta o carrinho com preços atuais e avisa sobre itens com problema. */
export async function getCartView(user: DiscordUserRef): Promise<CartView> {
  const cart = await getOrCreateCart(user);
  const items = await prisma.cartItem.findMany({
    where: { cartId: cart.id },
    include: { product: { include: { category: { select: { active: true } } } } },
    orderBy: { createdAt: "asc" },
  });

  const availability = await getAvailability(items.map((i) => i.product));
  const lines: CartLine[] = items.map((item) => {
    const p = item.product;
    const available = availabilityOf(availability, p.id);
    let problem: string | null = null;
    if (!p.active || p.archivedAt || !p.category?.active) problem = "indisponível no momento";
    else if (available !== null && available <= 0) problem = "esgotado";
    else if (available !== null && item.quantity > available) problem = `só restam ${available}`;

    return {
      productId: p.id,
      name: p.name,
      quantity: item.quantity,
      unitPriceCents: currentPriceCents(p),
      lineTotalCents: currentPriceCents(p) * item.quantity,
      available,
      problem,
    };
  });

  const subtotalCents = lines.reduce((sum, l) => sum + l.lineTotalCents, 0);
  const coupon =
    cart.couponCode && lines.length > 0 ? await evaluateCoupon(cart.couponCode, cart.userId, subtotalCents) : null;

  return {
    lines,
    subtotalCents,
    coupon,
    totalCents: subtotalCents - (coupon?.discountCents ?? 0),
    totalQuantity: lines.reduce((sum, l) => sum + l.quantity, 0),
    hasProblems: lines.some((l) => l.problem !== null),
  };
}
