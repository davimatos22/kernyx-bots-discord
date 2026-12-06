// Painel principal da loja (publicado no canal da loja e usado no /loja).
import { ButtonStyle } from "discord.js";
import type { RatingSummary } from "../../modules/reviews/review.service.js";
import { formatRating } from "../../modules/reviews/review.service.js";
import type { Settings } from "../../modules/settings/settings.definitions.js";
import type { StoreHighlights } from "../../modules/stats/stats.service.js";
import { formatBRL } from "../../utils/money.js";
import { truncate } from "../../utils/text.js";
import { CID } from "../custom-ids.js";
import type { View } from "../types.js";
import { withCharacter } from "./characters.js";
import { ic } from "./icons.js";
import { hexToColor } from "./theme.js";
import { button, card, divider, gallery, row, text } from "./v2.js";

interface StorePanelData {
  settings: Settings;
  highlights?: StoreHighlights | null;
  rating?: RatingSummary | null;
  /** Imagem do topo: link da imagem própria da loja ou o banner anexado (attachment://). */
  bannerUrl?: string | null;
}

export function storePanelView({ settings, highlights, rating, bannerUrl }: StorePanelData): View {
  const bestSellers = highlights?.bestSellers ?? [];
  const ratingLine =
    rating && rating.count > 0 && rating.average !== null
      ? `${ic("star")} **${formatRating(rating.average)}** · ${rating.count} ${rating.count === 1 ? "avaliação" : "avaliações"} de quem comprou`
      : null;

  const buttons = [
    button(CID.shopBrowse, "Ver produtos", ButtonStyle.Primary, ic("shop")),
    button(CID.cartView, "Carrinho", ButtonStyle.Secondary, ic("cart")),
    button(CID.ordersList, "Meus pedidos", ButtonStyle.Secondary, ic("orders")),
  ];
  if (settings.ticketCategoryId) buttons.push(button(CID.ticketOpen(), "Suporte", ButtonStyle.Secondary, ic("support")));

  return {
    components: [
      card(hexToColor(settings.storeColor), [
        bannerUrl && gallery({ url: bannerUrl, description: settings.storeTitle }),
        // Com o banner, o nome da loja já aparece na imagem.
        withCharacter(
          [bannerUrl ? null : `# ${settings.storeTitle}`, settings.storeDescription, ratingLine && `\n${ratingLine}`]
            .filter(Boolean)
            .join("\n"),
          "kex", "piscando",
        ),
        bestSellers.length > 0 && divider(),
        bestSellers.length > 0 &&
          text(
            `### ${ic("fire")} Mais vendidos\n` +
              bestSellers
                .map((p, i) => `\`${String(i + 1).padStart(2, "0")}\`  ${truncate(p.name, 60)}  ·  **${formatBRL(p.priceCents)}**`)
                .join("\n"),
          ),
        divider(),
        text(
          "### Como funciona\n" +
            `${ic("shop")}  Escolhe o produto e coloca no carrinho\n` +
            `${ic("pix")}  Paga no PIX, pelo QR code ou copia e cola\n` +
            `${ic("buy")}  Recebe no seu privado assim que o pagamento é confirmado`,
        ),
        row(...buttons),
        text(`-# ${settings.storeFooter ?? "Pagamento seguro via PIX · Seus dados ficam só com a loja"}`),
      ]),
    ],
  };
}
