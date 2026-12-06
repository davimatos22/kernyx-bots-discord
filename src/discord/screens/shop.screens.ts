// Telas da vitrine: consultam os dados e montam a interface.
import { getCategoryOrThrow, listShopCategories } from "../../modules/categories/category.service.js";
import {
  getAvailability,
  getProductAvailability,
  getShopProductOrThrow,
  listShopProducts,
  listVariants,
  availabilityOf,
  searchShopProducts,
} from "../../modules/products/product.service.js";
import { planProductIds } from "../../modules/activations/activation.service.js";
import { getProductRatings, getStoreRating } from "../../modules/reviews/review.service.js";
import { getSettings } from "../../modules/settings/settings.service.js";
import { getStoreHighlights } from "../../modules/stats/stats.service.js";
import { NotFoundError } from "../../lib/errors.js";
import { BANNER_FILE, storeBanner } from "../branding.js";
import type { View } from "../types.js";
import { PLAN_DEADLINE_NOTICE } from "../ui/activation.ui.js";
import { categoriesView, productsView, productView, searchResultsView } from "../ui/catalog.ui.js";
import { withNotice, type Notice } from "../ui/common.js";
import { storePanelView } from "../ui/store.ui.js";
import { hexToColor } from "../ui/theme.js";

async function themeColor(): Promise<number> {
  return hexToColor((await getSettings()).storeColor);
}

/** Painel da loja com destaques e nota média (o mesmo publicado no canal da loja). */
export async function homeScreen(): Promise<View> {
  const [settings, highlights, rating] = await Promise.all([getSettings(), getStoreHighlights(), getStoreRating()]);
  // Imagem própria da loja (se configurada) ou o banner gerado com o nome e a cor.
  const banner = settings.storeImageUrl ? null : storeBanner(settings);
  const view = storePanelView({ settings, highlights, rating, bannerUrl: settings.storeImageUrl ?? `attachment://${BANNER_FILE}` });
  return banner ? { ...view, files: [banner] } : view;
}

export async function categoriesScreen(page = 0, notice?: Notice): Promise<View> {
  const [result, color] = await Promise.all([listShopCategories(page), themeColor()]);
  return withNotice(categoriesView({ ...result, color }), notice);
}

export async function categoryScreen(categoryId: string, page: number): Promise<View> {
  const category = await getCategoryOrThrow(categoryId);
  if (!category.active) throw new NotFoundError("Esta categoria não está disponível no momento.");
  const [result, color] = await Promise.all([listShopProducts(categoryId, page), themeColor()]);
  const [availability, ratings] = await Promise.all([
    getAvailability(result.products),
    getProductRatings(result.products.map((p) => p.id)),
  ]);
  return productsView({
    category,
    products: result.products,
    availability,
    ratings,
    page: result.page,
    totalPages: result.totalPages,
    color,
  });
}

export async function productScreen(productId: string, notice?: Notice): Promise<View> {
  const product = await getShopProductOrThrow(productId);
  const [available, ratings, color, variants, plans] = await Promise.all([
    getProductAvailability(product),
    getProductRatings([product.id]),
    themeColor(),
    listVariants(product.id),
    planProductIds([product.id]),
  ]);
  const variantAvailability = await getAvailability(variants);
  const options = variants.map((v) => ({ product: v, available: availabilityOf(variantAvailability, v.id) }));
  const deadline = plans.has(product.id) ? PLAN_DEADLINE_NOTICE : null;
  return withNotice(productView(product, available, ratings.get(product.id), color, options, deadline), notice);
}

export async function searchScreen(query: string): Promise<View> {
  const [products, color] = await Promise.all([searchShopProducts(query), themeColor()]);
  const [availability, ratings] = await Promise.all([getAvailability(products), getProductRatings(products.map((p) => p.id))]);
  return searchResultsView({ query, products, availability, ratings, color });
}
