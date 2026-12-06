// Vitrine: categorias, produtos, página do produto e busca.
import { ButtonStyle, StringSelectMenuBuilder } from "discord.js";
import type { Category, Product } from "../../generated/prisma/client.js";
import type { ShopCategory } from "../../modules/categories/category.service.js";
import { availabilityLabel } from "../../modules/products/product.labels.js";
import { availabilityOf, type ProductWithCategory } from "../../modules/products/product.service.js";
import { formatRating, type RatingSummary } from "../../modules/reviews/review.service.js";
import { currentPriceCents, promoActive, promoPercent, type Priced } from "../../modules/products/pricing.js";
import { formatBRL } from "../../utils/money.js";
import { discordTime, truncate } from "../../utils/text.js";
import { CID } from "../custom-ids.js";
import type { View } from "../types.js";
import { withCharacter } from "./characters.js";
import { ic } from "./icons.js";
import { Colors } from "./theme.js";
import { button, card, divider, gallery, row, section, text } from "./v2.js";

/** Preço em negrito; na promoção, o normal riscado e o desconto. */
function priceText(product: Priced): string {
  if (!promoActive(product)) return `**${formatBRL(product.priceCents)}**`;
  return `~~${formatBRL(product.priceCents)}~~ **${formatBRL(product.promoPriceCents!)}** · -${promoPercent(product)}%`;
}

function categoryTitle(category: Pick<Category, "name" | "emoji">): string {
  return category.emoji ? `${category.emoji} ${category.name}` : `📁 ${category.name}`;
}

function ratingText(rating: RatingSummary | undefined): string | null {
  return rating && rating.count > 0 && rating.average !== null ? `⭐ ${formatRating(rating.average)} (${rating.count})` : null;
}

export function categoriesView(input: { categories: ShopCategory[]; page: number; totalPages: number; color: number }): View {
  const { categories, page, totalPages, color } = input;
  if (categories.length === 0) {
    return {
      components: [
        card(color, [
          withCharacter("## 🛍️ Produtos\nNenhum produto disponível agora. Volta daqui a pouco!", "kex", "dormindo"),
          row(button(CID.shopHome, "Início", ButtonStyle.Secondary, "🏠")),
        ]),
      ],
    };
  }

  const nav = [];
  if (totalPages > 1) {
    nav.push(
      button(CID.shopBrowsePage(page - 1), "Anterior", ButtonStyle.Secondary, "◀️").setDisabled(page <= 0),
      button(CID.shopBrowsePage(page + 1), "Próxima", ButtonStyle.Secondary, "▶️").setDisabled(page >= totalPages - 1),
    );
  }
  nav.push(
    button(CID.shopSearch, "Buscar", ButtonStyle.Secondary, "🔎"),
    button(CID.cartView, "Carrinho", ButtonStyle.Secondary, "🛒"),
    button(CID.shopHome, "Início", ButtonStyle.Secondary, "🏠"),
  );

  return {
    components: [
      card(color, [
        text(`## 🛍️ Produtos\nEscolhe uma categoria${totalPages > 1 ? ` · página ${page + 1} de ${totalPages}` : ""}`),
        divider(),
        ...categories.map((c) =>
          section(
            `### ${categoryTitle(c)}\n${c.description ? `${truncate(c.description, 150)}\n` : ""}-# ${c.productCount} ${
              c.productCount === 1 ? "produto" : "produtos"
            }`,
            button(CID.shopCategory(c.id, 0), "Abrir", ButtonStyle.Primary),
          ),
        ),
        divider(),
        row(...nav),
      ]),
    ],
  };
}

/** Uma linha de produto: imagem ao lado (se tiver) ou botão "Ver". */
function productCard(product: Product, available: number | null, rating?: RatingSummary) {
  const details = [`💰 ${priceText(product)}`, availabilityLabel(available), ratingText(rating)]
    .filter(Boolean)
    .join(" · ");
  const content = `**${truncate(product.name, 80)}**\n${details}`;
  return product.imageUrl
    ? section(content, { thumbnail: product.imageUrl, description: product.name })
    : section(content, button(CID.shopProduct(product.id), "Ver", ButtonStyle.Primary));
}

function productSelect(products: Product[], availability: Map<string, number | null>) {
  return new StringSelectMenuBuilder()
    .setCustomId(CID.shopProductSelect)
    .setPlaceholder("Escolhe um produto pra ver os detalhes")
    .addOptions(
      products.map((p) => ({
        label: truncate(p.name, 100),
        value: p.id,
        description: truncate(
          `${formatBRL(currentPriceCents(p))}${promoActive(p) ? " (promoção)" : ""} · ${availabilityLabel(availabilityOf(availability, p.id))}`,
          100,
        ),
      })),
    );
}

export function productsView(input: {
  category: Category;
  products: Product[];
  availability: Map<string, number | null>;
  ratings: Map<string, RatingSummary>;
  page: number;
  totalPages: number;
  color: number;
}): View {
  const { category, products, availability, ratings, page, totalPages, color } = input;
  const header = text(`## ${categoryTitle(category)}${category.description ? `\n${truncate(category.description, 300)}` : ""}`);

  if (products.length === 0) {
    return {
      components: [
        card(color, [
          header,
          text("Nada disponível nessa categoria agora."),
          row(button(CID.shopBrowse, "Categorias", ButtonStyle.Secondary, "⬅️")),
        ]),
      ],
    };
  }

  const nav = [button(CID.shopBrowse, "Categorias", ButtonStyle.Secondary, "⬅️")];
  if (totalPages > 1) {
    nav.push(
      button(CID.shopCategory(category.id, page - 1), "Anterior", ButtonStyle.Secondary, "◀️").setDisabled(page <= 0),
      button(CID.shopCategory(category.id, page + 1), "Próxima", ButtonStyle.Secondary, "▶️").setDisabled(
        page >= totalPages - 1,
      ),
    );
  }
  nav.push(button(CID.cartView, "Carrinho", ButtonStyle.Secondary, "🛒"));

  return {
    components: [
      card(color, [
        header,
        divider(),
        ...products.map((p) => productCard(p, availabilityOf(availability, p.id), ratings.get(p.id))),
        row(productSelect(products, availability)),
        row(...nav),
        totalPages > 1 && text(`-# Página ${page + 1} de ${totalPages}`),
      ]),
    ],
  };
}

export function searchResultsView(input: {
  query: string;
  products: Product[];
  availability: Map<string, number | null>;
  ratings: Map<string, RatingSummary>;
  color: number;
}): View {
  const { query, products, availability, ratings, color } = input;
  const nav = row(
    button(CID.shopSearch, "Nova busca", ButtonStyle.Secondary, "🔎"),
    button(CID.shopBrowse, "Categorias", ButtonStyle.Secondary, "⬅️"),
    button(CID.cartView, "Carrinho", ButtonStyle.Secondary, "🛒"),
  );
  if (products.length === 0) {
    return {
      components: [
        card(color, [
          withCharacter(`## 🔎 Busca: "${truncate(query, 50)}"\nNão achei nada com isso. Tenta outra palavra.`, "kex", "pensando"),
          nav,
        ]),
      ],
    };
  }
  return {
    components: [
      card(color, [
        text(`## 🔎 Busca: "${truncate(query, 50)}"\n-# ${products.length} ${products.length === 1 ? "resultado" : "resultados"}`),
        divider(),
        ...products.map((p) => productCard(p, availabilityOf(availability, p.id), ratings.get(p.id))),
        row(productSelect(products, availability)),
        nav,
      ]),
    ],
  };
}

/** Botões de compra: "Comprar agora" já leva para a confirmação do pedido. */
function buyButtons(productId: string, disabled: boolean) {
  return [
    button(CID.cartBuyNow(productId), disabled ? "Indisponível" : "Comprar agora", ButtonStyle.Success, ic("buy")).setDisabled(disabled),
    button(CID.cartAdd(productId, 1), "Adicionar ao carrinho", ButtonStyle.Secondary, ic("cart")).setDisabled(disabled),
    button(CID.cartQuantityModal(productId), "Quantidade", ButtonStyle.Secondary, ic("plus")).setDisabled(disabled),
  ];
}

/** Uma opção do menu de variações. */
interface VariantOption {
  product: Product;
  available: number | null;
}

/** Menu "Escolha a opção": o produto principal e as variações dele. */
function variantSelect(all: VariantOption[]) {
  const options = all.filter((o, index) => all.findIndex((other) => other.product.id === o.product.id) === index);
  return new StringSelectMenuBuilder()
    .setCustomId(CID.cartVariant)
    .setPlaceholder("Escolha a opção e compre")
    .addOptions(
      options.slice(0, 25).map(({ product, available }) => ({
        label: truncate(product.name, 100),
        value: product.id,
        description: truncate(
          `${formatBRL(currentPriceCents(product))}${promoActive(product) ? " (promoção)" : ""} · ${availabilityLabel(available)}`,
          100,
        ),
      })),
    );
}

/** "Me avisa quando voltar" (produto esgotado). */
function restockButton(productId: string) {
  return button(CID.stockAlert(productId), "Me avisa quando voltar", ButtonStyle.Primary, ic("bell"));
}

/** Linhas curtas com preço, estoque, entrega e nota, uma embaixo da outra. */
function productLines(product: Product, available: number | null, rating: RatingSummary | undefined): string {
  const stock =
    available === null ? "Disponível" : available <= 0 ? "Esgotado" : `${available} em estoque`;
  const delivery =
    product.deliveryType === "ROLE" && product.deliveryRoleId
      ? `${ic("user")}  Cargo <@&${product.deliveryRoleId}> ${product.roleDays ? `por ${product.roleDays} ${product.roleDays === 1 ? "dia" : "dias"}` : "para sempre"}`
      : product.deliveryType === "MANUAL"
      ? `${ic("hand")}  Entregue pela equipe`
      : product.deliveryType === "FILE"
        ? `${ic("file")}  Arquivo enviado assim que o pagamento é confirmado`
        : `${ic("buy")}  Entrega automática após a confirmação do pagamento`;
  return [
    `${ic(promoActive(product) ? "fire" : "price")}  ${priceText(product)}`,
    promoActive(product) && `${ic("clock")}  Promoção acaba ${discordTime(product.promoEndsAt!, "R")}`,
    `${ic(available !== null && available <= 0 ? "cross" : "stock")}  ${stock}`,
    delivery,
    rating && rating.count > 0 && rating.average !== null
      ? `${ic("star")}  ${formatRating(rating.average)} · ${rating.count} ${rating.count === 1 ? "avaliação" : "avaliações"}`
      : null,
  ]
    .filter(Boolean)
    .join("\n");
}

export function productView(
  product: ProductWithCategory,
  available: number | null,
  rating: RatingSummary | undefined,
  color: number,
  variants: VariantOption[] = [],
  /** Aviso de prazo de entrega (planos da loja oficial do Kernyx). */
  deadlineNotice: string | null = null,
): View {
  const soldOut = available !== null && available <= 0;
  const backId = product.categoryId ? CID.shopCategory(product.categoryId, 0) : CID.shopBrowse;

  return {
    components: [
      card(color, [
        product.imageUrl && gallery({ url: product.imageUrl, description: product.name }),
        text(`## ${product.name}${product.description ? `\n${product.description}` : ""}`),
        divider(),
        text(productLines(product, available, rating)),
        deadlineNotice ? text(deadlineNotice) : null,
        variants.length > 0
          ? row(variantSelect([{ product, available }, ...variants]))
          : row(...buyButtons(product.id, soldOut), ...(soldOut ? [restockButton(product.id)] : [])),
        row(
          button(backId, "Voltar", ButtonStyle.Secondary, "⬅️"),
          button(CID.cartView, "Ver carrinho", ButtonStyle.Secondary, "🛒"),
        ),
        product.category && text(`-# Categoria: ${product.category.name}`),
      ]),
    ],
  };
}

/**
 * Anúncio público do produto num canal: todo mundo vê e compra direto daqui.
 * As telas de compra que abrem depois aparecem só para quem clicou.
 */
export function productPostView(input: {
  product: ProductWithCategory;
  available: number | null;
  rating: RatingSummary | undefined;
  color: number;
  /** false quando o produto foi desativado, removido ou a categoria saiu da loja. */
  onSale: boolean;
  mention?: "everyone" | "here" | null;
  /** Imagem quando o produto não tem foto (banner anexado). */
  fallbackImageUrl?: string | null;
  /** Outras opções do mesmo produto (ex.: 90 e 365 dias). */
  variants?: VariantOption[];
  /** Aviso de prazo de entrega (planos da loja oficial do Kernyx). */
  deadlineNotice?: string | null;
}): View {
  const { product, available, rating, color, onSale } = input;
  const soldOut = available !== null && available <= 0;
  const status = !onSale ? "Esse produto não está à venda no momento." : soldOut ? "Acabou o estoque. Volta logo que a gente repõe!" : null;
  const image = product.imageUrl ?? input.fallbackImageUrl;

  return {
    components: [
      ...(input.mention ? [text(`@${input.mention}`)] : []),
      card(onSale && !soldOut ? color : Colors.neutral, [
        image && gallery({ url: image, description: product.name }),
        text(`## ${product.name}${product.description ? `\n${product.description}` : ""}`),
        divider(),
        text(productLines(product, onSale ? available : 0, rating)),
        input.deadlineNotice ? text(input.deadlineNotice) : null,
        status && text(`-# ${status}`),
        onSale && input.variants && input.variants.length > 0
          ? row(variantSelect([{ product, available }, ...input.variants]))
          : row(
              ...buyButtons(product.id, !onSale || soldOut),
              button(CID.cartView, "Carrinho", ButtonStyle.Secondary, ic("orders")),
              ...(onSale && soldOut ? [restockButton(product.id)] : []),
            ),
        onSale && input.variants && input.variants.length > 0 && row(button(CID.cartView, "Carrinho", ButtonStyle.Secondary, ic("orders"))),
        text("-# Pagamento via PIX · as telas da compra aparecem só pra você"),
      ]),
    ],
  };
}
