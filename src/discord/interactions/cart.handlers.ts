// Ações do carrinho e finalização da compra.
import { MessageFlags, type ButtonInteraction, type ModalSubmitInteraction, type StringSelectMenuInteraction } from "discord.js";
import { CHECKOUT_COOLDOWN_MS, LOW_STOCK_THRESHOLD, MAX_QTY_PER_ITEM } from "../../config/constants.js";
import { env } from "../../config/env.js";
import { BusinessRuleError, isAppError, ValidationError } from "../../lib/errors.js";
import {
  addToCart,
  applyCouponToCart,
  changeCartQuantity,
  clearCart,
  getCartView,
  removeCouponFromCart,
  removeFromCart,
  setCartQuantity,
} from "../../modules/cart/cart.service.js";
import { checkoutCart, getOrderById, type OrderWithItems } from "../../modules/orders/order.service.js";
import { isAutomaticPayment } from "../../modules/orders/payment.service.js";
import { createChargeForOrder } from "../../modules/payments/provider.service.js";
import { getShopProductOrThrow } from "../../modules/products/product.service.js";
import { findLowStock } from "../../modules/stock/stock.service.js";
import { logger } from "../../lib/logger.js";
import { openInCartChannel, scheduleCartCloseAfterCheckout } from "../cart-channels.js";
import { openOrderChannel } from "../order-channels.js";
import { channelUrl } from "../tickets.js";
import { orderChannelRedirectView } from "../ui/order-channel.ui.js";
import { audit } from "../../modules/audit/audit.service.js";
import { AuditType } from "../../modules/audit/audit.types.js";
import { getSettings } from "../../modules/settings/settings.service.js";
import { hitCooldown } from "../cooldown.js";
import { FIELD } from "../custom-ids.js";
import { DISCORD_UNAVAILABLE_MESSAGE, fetchUnlessGone } from "../discord-errors.js";
import { sendDm, sendToStaffChannel } from "../notify.js";
import { userRef } from "../permissions.js";
import { deferView, openView, showView, type ViewInteraction } from "../respond.js";
import { cartItemScreen, cartScreen, checkoutScreen } from "../screens/cart.screens.js";
import { orderPixDmView, orderViewFor } from "../screens/order.screens.js";
import { lowStockAlertView } from "../ui/payment.ui.js";
import { productScreen } from "../screens/shop.screens.js";
import type { ComponentHandler, View } from "../types.js";
import { clearCartConfirmView, couponResultView } from "../ui/cart.ui.js";
import { withNotice, type Notice } from "../ui/common.js";
import { couponModal, quantityModal } from "../ui/modals.js";

/** Executa a ação; se for um erro "esperado", mostra a tela de fallback com o aviso. */
async function attempt(action: () => Promise<View>, fallback: (message: string) => Promise<View>): Promise<View> {
  try {
    return await action();
  } catch (err) {
    if (isAppError(err)) return fallback(err.userMessage);
    throw err;
  }
}

/** "Carrinho" (botão ou /carrinho): com itens, abre no canal de carrinho do cliente (se o recurso estiver ligado). */
export async function showCart(i: ViewInteraction): Promise<void> {
  const cart = await getCartView(userRef(i));
  if (cart.lines.length === 0) return openView(i, () => cartScreen(userRef(i)));
  return openInCartChannel(
    i,
    () => cartScreen(userRef(i)),
    (message) => cartScreen(userRef(i), { kind: "error", text: message }),
  );
}

export const cartView: ComponentHandler<ButtonInteraction> = (i) => showCart(i);

export const cartAdd: ComponentHandler<ButtonInteraction> = (i, [productId = "", qty = "1"]) =>
  openInCartChannel(
    i,
    async () => {
      const name = await addToCart(userRef(i), productId, Number.parseInt(qty, 10) || 1);
      return cartScreen(userRef(i), { kind: "success", text: `✅ **${name}** tá no seu carrinho.` });
    },
    (message) => productScreen(productId, { kind: "error", text: message }),
  );

/**
 * "Comprar agora": coloca 1 unidade no carrinho (se ainda não estiver lá) e
 * já mostra a confirmação do pedido. Mais um clique e o PIX aparece.
 */
export const cartBuyNow: ComponentHandler<ButtonInteraction> = (i, [productId = ""]) => buyNow(i, productId);

/** Menu de variações: compra a opção escolhida. */
export const cartVariantSelect: ComponentHandler<StringSelectMenuInteraction> = (i) => buyNow(i, i.values[0] ?? "");

function buyNow(i: ViewInteraction, productId: string): Promise<void> {
  return openInCartChannel(
    i,
    async () => {
      const cart = await getCartView(userRef(i));
      const alreadyIn = cart.lines.some((l) => l.productId === productId);
      const name = alreadyIn ? null : await addToCart(userRef(i), productId, 1);
      return withNotice(await checkoutScreen(userRef(i)), {
        kind: "success",
        text: name
          ? `✅ **${name}** tá no seu carrinho. Confere e confirma pra gerar o PIX.`
          : "🛒 Esse produto já tava no seu carrinho. Confere e confirma pra gerar o PIX.",
      });
    },
    (message) => cartScreen(userRef(i), { kind: "error", text: message }),
  );
}

/** Abre o formulário de quantidade (precisa ser a primeira resposta, sem "defer"). */
export const cartQuantityModal: ComponentHandler<ButtonInteraction> = async (i, [productId = ""]) => {
  const product = await getShopProductOrThrow(productId);
  const cart = await getCartView(userRef(i));
  const current = cart.lines.find((l) => l.productId === productId)?.quantity;
  await i.showModal(quantityModal(product, current));
};

export const cartQuantitySubmit: ComponentHandler<ModalSubmitInteraction> = (i, [productId = ""]) =>
  openInCartChannel(
    i,
    async () => {
      const raw = i.fields.getTextInputValue(FIELD.quantity).trim();
      const quantity = /^\d{1,2}$/.test(raw) ? Number.parseInt(raw, 10) : Number.NaN;
      if (Number.isNaN(quantity) || quantity > MAX_QTY_PER_ITEM) {
        throw new ValidationError(`Digita um número de 0 a ${MAX_QTY_PER_ITEM}.`);
      }
      await setCartQuantity(userRef(i), productId, quantity);
      return cartScreen(userRef(i), {
        kind: "success",
        text: quantity === 0 ? "🗑️ Item tirado do carrinho." : "✅ Quantidade atualizada.",
      });
    },
    (message) => cartScreen(userRef(i), { kind: "error", text: message }),
  );

export const cartManageSelect: ComponentHandler<StringSelectMenuInteraction> = (i) =>
  openView(i, () => cartItemScreen(userRef(i), i.values[0] ?? ""));

function changeBy(delta: number): ComponentHandler<ButtonInteraction> {
  return (i, [productId = ""]) =>
    openView(i, () =>
      attempt(
        async () => {
          await changeCartQuantity(userRef(i), productId, delta);
          return cartItemScreen(userRef(i), productId);
        },
        (message) => cartItemScreen(userRef(i), productId, { kind: "error", text: message }),
      ),
    );
}

export const cartIncrement = changeBy(1);
export const cartDecrement = changeBy(-1);

export const cartRemove: ComponentHandler<ButtonInteraction> = (i, [productId = ""]) =>
  openView(i, async () => {
    await removeFromCart(userRef(i), productId);
    return cartScreen(userRef(i), { kind: "success", text: "🗑️ Item tirado do carrinho." });
  });

export const cartClear: ComponentHandler<ButtonInteraction> = (i) => openView(i, async () => clearCartConfirmView());

export const cartClearConfirm: ComponentHandler<ButtonInteraction> = (i) =>
  openView(i, async () => {
    await clearCart(userRef(i));
    return cartScreen(userRef(i), { kind: "success", text: "🗑️ Carrinho esvaziado." });
  });

export const cartCheckout: ComponentHandler<ButtonInteraction> = (i) => openView(i, () => checkoutScreen(userRef(i)));

/**
 * Pelo privado (botões de mensagens antigas), quem saiu ou foi banido do servidor da loja não cria
 * pedido novo. No servidor, quem clica já é membro.
 */
async function assertMemberOfStore(i: ButtonInteraction): Promise<void> {
  if (i.inGuild()) return;
  const member = await i.client.guilds
    .fetch(env.DISCORD_GUILD_ID)
    .then((guild) => fetchUnlessGone(guild.members.fetch({ user: i.user.id, force: true })))
    .catch(() => {
      throw new BusinessRuleError(DISCORD_UNAVAILABLE_MESSAGE);
    });
  if (!member) throw new BusinessRuleError("🚪 Você precisa estar no servidor da loja para comprar.");
}

export const cartConfirm: ComponentHandler<ButtonInteraction> = async (i) => {
  const wait = hitCooldown(i.user.id, "checkout", CHECKOUT_COOLDOWN_MS);
  if (wait > 0) {
    await openView(i, () =>
      cartScreen(userRef(i), { kind: "warning", text: "⏳ Seu pedido já tá sendo criado. Espera uns segundinhos." }),
    );
    return;
  }
  const result: { order?: OrderWithItems } = {};
  await openView(i, () =>
    attempt(
      async () => {
        await assertMemberOfStore(i);
        let order = await checkoutCart(userRef(i));
        if (isAutomaticPayment(order)) {
          // Cobrança própria no Mercado Pago (se falhar, o pedido mostra "Verificar pagamento" para tentar de novo).
          await createChargeForOrder(order.id);
          order = await getOrderById(order.id);
        }
        result.order = order;
        const view = await orderViewFor(order, { discordId: i.user.id, isStaff: false }, {
          kind: "success",
          text: `✅ Pedido **${order.code}** criado! Os produtos estão guardados pra você. É só pagar o PIX aqui embaixo.`,
        });
        // Com os canais de carrinho ligados, o pagamento segue num canal só do pedido (o carrinho fica
        // só para montar o carrinho). Se o canal não puder ser criado, o PIX aparece aqui mesmo.
        const channelId = await orderChannelFor(i, order, view);
        return channelId ? orderChannelRedirectView(order.code, channelId, channelUrl(channelId)) : view;
      },
      (message) => cartScreen(userRef(i), { kind: "error", text: message }),
    ),
  );
  if (result.order) await afterCheckout(i, result.order);
};

let lastOrderChannelAlert = 0;

/** Abre o canal do pedido com a tela do pedido. null = recurso desligado ou o Discord não deixou. */
async function orderChannelFor(i: ButtonInteraction, order: OrderWithItems, view: View): Promise<string | null> {
  if (!i.inGuild() || !i.guild || !(await getSettings()).cartCategoryId) return null;
  try {
    const channel = await openOrderChannel(i.guild, userRef(i), order, view);
    await scheduleCartCloseAfterCheckout(i.user.id);
    return channel.id;
  } catch (err) {
    logger.warn({ err, orderId: order.id }, "Não foi possível criar o canal do pedido; o PIX segue no carrinho.");
    if (Date.now() - lastOrderChannelAlert > 10 * 60_000) {
      lastOrderChannelAlert = Date.now();
      await audit({
        type: AuditType.Error,
        actorId: "system",
        targetType: "order_channel",
        targetId: "create",
        summary:
          "Não consegui criar um canal de pedido. Confira se o bot tem \"Gerenciar canais\" na categoria dos pedidos (/config carrinhos). " +
          "Enquanto isso, o pagamento continua no canal de carrinho.",
      }).catch(() => undefined);
    }
    return null;
  }
}

/** Depois do pedido: PIX também por DM (fica no celular) e aviso de estoque baixo para a equipe. */
async function afterCheckout(i: ButtonInteraction, order: OrderWithItems): Promise<void> {
  try {
    const dm = await orderPixDmView(order);
    if (dm) await sendDm(i.client, i.user.id, dm);
    const low = await findLowStock(
      order.items.map((item) => item.productId),
      LOW_STOCK_THRESHOLD,
    );
    // Só avisa quando a venda fez o produto cruzar o limite (evita repetir a cada compra).
    const crossed = low.filter((p) => {
      const sold = order.items.filter((item) => item.productId === p.id).reduce((sum, item) => sum + item.quantity, 0);
      return p.available + sold > LOW_STOCK_THRESHOLD || p.available === 0;
    });
    if (crossed.length > 0) await sendToStaffChannel(i.client, lowStockAlertView(crossed));
  } catch (err) {
    logger.warn({ err }, "Falha nos avisos depois do pedido.");
  }
}

// ---------------------------------------------------------------------
// Cupom
// ---------------------------------------------------------------------

function screenFor(i: ButtonInteraction | ModalSubmitInteraction, from: string, notice?: Notice): Promise<View> {
  return from === "checkout"
    ? checkoutScreen(userRef(i)).then((view) => withNotice(view, notice))
    : cartScreen(userRef(i), notice);
}

/** Abre o formulário do cupom (precisa ser a primeira resposta). */
export const cartCouponModal: ComponentHandler<ButtonInteraction> = async (i, [from = "cart"]) => {
  await i.showModal(couponModal(from === "checkout" ? "checkout" : "cart"));
};

/**
 * Aplica o cupom, atualiza a tela (novo total) e responde com uma mensagem
 * nova logo abaixo, dizendo claramente se o cupom deu certo ou não.
 */
export const cartCouponSubmit: ComponentHandler<ModalSubmitInteraction> = async (i, [from = "cart"]) => {
  await deferView(i);
  const typed = i.fields.getTextInputValue(FIELD.coupon).trim();
  let result: View;
  try {
    const coupon = await applyCouponToCart(userRef(i), typed);
    const cart = await getCartView(userRef(i));
    result = couponResultView({
      ok: true,
      code: coupon.code,
      label: coupon.label,
      discountCents: coupon.discountCents,
      totalCents: cart.totalCents,
    });
  } catch (err) {
    if (!isAppError(err)) throw err;
    result = couponResultView({ ok: false, typed, message: err.userMessage });
  }
  await showView(i, await screenFor(i, from));
  await i.followUp({ components: result.components, flags: MessageFlags.IsComponentsV2 | MessageFlags.Ephemeral });
};

export const cartCouponRemove: ComponentHandler<ButtonInteraction> = (i, [from = "cart"]) =>
  openView(i, async () => {
    await removeCouponFromCart(userRef(i));
    return screenFor(i, from, { kind: "info", text: "🎟️ Cupom tirado." });
  });
