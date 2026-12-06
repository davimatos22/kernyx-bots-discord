import { ButtonStyle, StringSelectMenuBuilder } from "discord.js";
import { MAX_QTY_PER_ITEM } from "../../config/constants.js";
import type { CartLine, CartView } from "../../modules/cart/cart.service.js";
import { formatBRL } from "../../utils/money.js";
import { formatDuration, truncate } from "../../utils/text.js";
import { CID } from "../custom-ids.js";
import type { View } from "../types.js";
import { withCharacter } from "./characters.js";
import { Colors } from "./theme.js";
import { button, card, divider, facts, row, text } from "./v2.js";

function cartLines(cart: CartView): string {
  return cart.lines
    .map((l) => {
      const base = `**${l.quantity}x ${l.name}** — ${formatBRL(l.lineTotalCents)}`;
      return l.problem ? `${base}\n⚠️ _${l.problem}_` : base;
    })
    .join("\n");
}

/** Bloco de valores: subtotal, cupom e total. */
function totalsText(cart: CartView): string {
  if (!cart.coupon) return `### Total: ${formatBRL(cart.totalCents)}`;
  const couponLine = cart.coupon.problem
    ? `🎟️ \`${cart.coupon.code}\` — ⚠️ ${cart.coupon.problem}`
    : `🎟️ \`${cart.coupon.code}\` (${cart.coupon.label}): **-${formatBRL(cart.coupon.discountCents)}**`;
  return `Subtotal: ${formatBRL(cart.subtotalCents)}\n${couponLine}\n### Total: ${formatBRL(cart.totalCents)}`;
}

function couponButton(cart: CartView, from: "cart" | "checkout") {
  return cart.coupon
    ? button(CID.cartCouponRemove(from), "Remover cupom", ButtonStyle.Secondary, "🎟️")
    : button(CID.cartCouponModal(from), "Tenho um cupom", ButtonStyle.Secondary, "🎟️");
}

export function cartView(cart: CartView, color: number): View {
  if (cart.lines.length === 0) {
    return {
      components: [
        card(color, [
          withCharacter("## 🛒 Seu carrinho\nTá vazio por enquanto. Dá uma olhada nos produtos e escolhe o que quiser.", "kex", "pensando"),
          row(
            button(CID.shopBrowse, "Ver produtos", ButtonStyle.Primary, "🛍️"),
            button(CID.ordersList, "Meus pedidos", ButtonStyle.Secondary, "📋"),
          ),
        ]),
      ],
    };
  }

  const manage = new StringSelectMenuBuilder()
    .setCustomId(CID.cartManageSelect)
    .setPlaceholder("Alterar ou tirar um item")
    .addOptions(
      cart.lines.map((l) => ({
        label: truncate(l.name, 100),
        value: l.productId,
        description: truncate(`${l.quantity}x · ${formatBRL(l.unitPriceCents)} cada`, 100),
      })),
    );

  return {
    components: [
      card(color, [
        withCharacter(`## 🛒 Seu carrinho\n-# ${cart.totalQuantity} ${cart.totalQuantity === 1 ? "item" : "itens"}`, "kex", "joinha"),
        divider(),
        text(cartLines(cart)),
        divider(),
        text(totalsText(cart)),
        cart.hasProblems &&
          text("⚠️ Tem item que precisa de ajuste antes de fechar o pedido. Escolhe ele aqui embaixo pra alterar ou tirar."),
        row(manage),
        row(
          button(CID.cartCheckout, "Finalizar compra", ButtonStyle.Success, "✅").setDisabled(cart.hasProblems),
          couponButton(cart, "cart"),
          button(CID.shopBrowse, "Ver mais produtos", ButtonStyle.Secondary, "🛍️"),
          button(CID.cartClear, "Esvaziar", ButtonStyle.Danger, "🗑️"),
        ),
        text("-# Preço e estoque são confirmados quando você fecha o pedido."),
      ]),
    ],
  };
}

export function cartItemView(line: CartLine, color: number): View {
  return {
    components: [
      card(color, [
        text(`## ✏️ ${line.name}`),
        text(
          facts([
            ["Quantidade", `**${line.quantity}**`],
            ["Preço unitário", formatBRL(line.unitPriceCents)],
            ["Subtotal", `**${formatBRL(line.lineTotalCents)}**`],
          ]),
        ),
        line.problem && text(`⚠️ ${line.problem}`),
        row(
          button(CID.cartDecrement(line.productId), "1", ButtonStyle.Secondary, "➖"),
          button(CID.cartIncrement(line.productId), "1", ButtonStyle.Secondary, "➕").setDisabled(line.quantity >= MAX_QTY_PER_ITEM),
          button(CID.cartQuantityModal(line.productId), "Quantidade", ButtonStyle.Primary, "🔢"),
          button(CID.cartRemove(line.productId), "Remover", ButtonStyle.Danger, "🗑️"),
        ),
        row(button(CID.cartView, "Voltar ao carrinho", ButtonStyle.Secondary, "⬅️")),
      ]),
    ],
  };
}

export function clearCartConfirmView(): View {
  return {
    components: [
      card(Colors.warning, [
        text("## 🗑️ Esvaziar o carrinho?\nTodos os itens saem do carrinho."),
        row(
          button(CID.cartClearConfirm, "Sim, esvaziar", ButtonStyle.Danger),
          button(CID.cartView, "Cancelar", ButtonStyle.Secondary),
        ),
      ]),
    ],
  };
}

/** deadlineNotice: aviso de prazo de entrega (carrinho com plano da loja oficial do Kernyx). */
export function checkoutConfirmView(cart: CartView, expirationMinutes: number, color: number, deadlineNotice: string | null = null): View {
  return {
    components: [
      card(color, [
        withCharacter("## 🧾 Confere seu pedido", "kex", "piscando"),
        divider(),
        text(cartLines(cart)),
        divider(),
        text(totalsText(cart)),
        text(
          facts([
            ["💠 Pagamento", "PIX (QR code ou copia e cola)"],
            ["⏳ Prazo", `${formatDuration(expirationMinutes)} para pagar`],
          ]) + "\nQuando você confirmar, os produtos ficam **guardados pra você** e o QR code do PIX aparece na hora.",
        ),
        deadlineNotice ? text(deadlineNotice) : null,
        row(
          button(CID.cartConfirm, "Confirmar e pagar com PIX", ButtonStyle.Success, "💠"),
          couponButton(cart, "checkout"),
          button(CID.cartView, "Voltar ao carrinho", ButtonStyle.Secondary, "⬅️"),
        ),
      ]),
    ],
  };
}

/** Resposta ao cupom digitado: mensagem nova, logo abaixo, impossível de passar despercebida. */
export function couponResultView(
  result:
    | { ok: true; code: string; label: string; discountCents: number; totalCents: number }
    | { ok: false; typed: string; message: string },
): View {
  if (result.ok) {
    return {
      components: [
        card(Colors.success, [
          withCharacter(
            `## ✅ Cupom aplicado\n` +
              `🎟️ **${result.code}** · ${result.label}\n` +
              `Você economiza **${formatBRL(result.discountCents)}** e o total fica **${formatBRL(result.totalCents)}**.`,
            "kex", "joinha",
          ),
        ]),
      ],
    };
  }
  return {
    components: [
      card(Colors.danger, [
        withCharacter(
          `## ❌ Esse cupom não funcionou\n${result.message}\n` +
            `-# Você digitou \`${truncate(result.typed, 30) || "(vazio)"}\`. Confere as letras e os números (sem espaço) e tenta de novo no botão **Tenho um cupom**.`,
          "kex", "surpreso",
        ),
      ]),
    ],
  };
}
