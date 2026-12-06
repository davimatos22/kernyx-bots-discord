import { planProductIds } from "../../modules/activations/activation.service.js";
import { getCartView } from "../../modules/cart/cart.service.js";
import { getSettings } from "../../modules/settings/settings.service.js";
import type { DiscordUserRef } from "../../modules/users/user.service.js";
import type { View } from "../types.js";
import { PLAN_DEADLINE_NOTICE } from "../ui/activation.ui.js";
import { cartItemView, cartView, checkoutConfirmView } from "../ui/cart.ui.js";
import { withNotice, type Notice } from "../ui/common.js";
import { hexToColor } from "../ui/theme.js";

export async function cartScreen(user: DiscordUserRef, notice?: Notice): Promise<View> {
  const [cart, settings] = await Promise.all([getCartView(user), getSettings()]);
  return withNotice(cartView(cart, hexToColor(settings.storeColor)), notice);
}

export async function cartItemScreen(user: DiscordUserRef, productId: string, notice?: Notice): Promise<View> {
  const [cart, settings] = await Promise.all([getCartView(user), getSettings()]);
  const line = cart.lines.find((l) => l.productId === productId);
  // Se o item já não está no carrinho (ex.: removido em outra tela), volta para o carrinho.
  if (!line) return withNotice(cartView(cart, hexToColor(settings.storeColor)), notice);
  return withNotice(cartItemView(line, hexToColor(settings.storeColor)), notice);
}

export async function checkoutScreen(user: DiscordUserRef): Promise<View> {
  const [cart, settings] = await Promise.all([getCartView(user), getSettings()]);
  const color = hexToColor(settings.storeColor);
  if (cart.lines.length === 0) {
    return withNotice(cartView(cart, color), { kind: "warning", text: "🛒 Seu carrinho está vazio." });
  }
  if (cart.hasProblems) {
    return withNotice(cartView(cart, color), {
      kind: "warning",
      text: "⚠️ Alguns itens do carrinho precisam de ajuste antes de finalizar.",
    });
  }
  if (cart.coupon?.problem) {
    return withNotice(cartView(cart, color), {
      kind: "warning",
      text: `🎟️ O cupom **${cart.coupon.code}** não pode ser usado: ${cart.coupon.problem}. Remova-o para continuar.`,
    });
  }
  const plans = await planProductIds(cart.lines.map((l) => l.productId));
  return checkoutConfirmView(cart, settings.orderExpirationMinutes, color, plans.size > 0 ? PLAN_DEADLINE_NOTICE : null);
}
