// Avaliações: pedido de nota (DM), agradecimento, publicação e registro para a equipe.
import { ButtonStyle } from "discord.js";
import type { OrderWithItems } from "../../modules/orders/order.service.js";
import { stars, type ReviewWithRefs } from "../../modules/reviews/review.service.js";
import { truncate } from "../../utils/text.js";
import { CID } from "../custom-ids.js";
import type { View } from "../types.js";
import { withCharacter } from "./characters.js";
import { Colors } from "./theme.js";
import { button, card, row, text } from "./v2.js";

function productNames(items: { productName: string; quantity: number }[]): string {
  return truncate(items.map((i) => (i.quantity > 1 ? `${i.quantity}x ${i.productName}` : i.productName)).join(", "), 200);
}

/** DM pedindo a avaliação (clicar numa estrela abre um formulário com comentário opcional). */
export function reviewRequestDm(order: OrderWithItems): View {
  return {
    components: [
      card(Colors.warning, [
        withCharacter(
          `## ⭐ Como foi sua compra?\n` +
            `Pedido **${order.code}** · ${productNames(order.items)}\n` +
            "Sua nota ajuda quem vai comprar depois e leva uns 10 segundos.",
          "kex", "piscando",
        ),
        row(
          ...[1, 2, 3, 4, 5].map((n) =>
            button(CID.reviewRate(order.id, n), `${n}`, n >= 4 ? ButtonStyle.Success : ButtonStyle.Secondary, "⭐"),
          ),
        ),
      ]),
    ],
  };
}

export function reviewThanksView(rating: number, published: boolean): View {
  return {
    components: [
      card(Colors.success, [
        withCharacter(
          `## Valeu pela avaliação!\n${stars(rating)}\n` +
            (published ? "Ela já aparece no canal de avaliações da loja." : "A loja recebeu sua nota."),
          "kex", "comemorando",
        ),
      ]),
    ],
  };
}

/** Avaliação publicada no canal de avaliações. */
export function publicReviewView(review: ReviewWithRefs): View {
  return {
    components: [
      card(Colors.warning, [
        text(
          `### ${stars(review.rating)}  ${review.rating}/5\n` +
            `**${review.user.username}** comprou ${productNames(review.order.items)}` +
            (review.comment ? `\n>>> ${truncate(review.comment, 500)}` : ""),
        ),
      ]),
    ],
  };
}

/** Registro para a equipe, com opção de ocultar a avaliação. */
export function staffReviewView(review: ReviewWithRefs, hiddenBy?: string): View {
  return {
    components: [
      card(hiddenBy ? Colors.neutral : Colors.warning, [
        text(
          `## ⭐ Nova avaliação · pedido ${review.order.code}\n` +
            `${stars(review.rating)} **${review.rating}/5** por <@${review.user.discordId}>` +
            (review.comment ? `\n>>> ${truncate(review.comment, 500)}` : "") +
            (hiddenBy ? `\n\n🙈 Ocultada por <@${hiddenBy}>.` : ""),
        ),
        !hiddenBy && row(button(CID.reviewHide(review.id), "Ocultar avaliação", ButtonStyle.Secondary, "🙈")),
      ]),
    ],
  };
}
