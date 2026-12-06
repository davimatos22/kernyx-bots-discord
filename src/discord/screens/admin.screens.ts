// Telas de administração: cartão do produto, lista de produtos e ficha do cliente.
import type { Client } from "discord.js";
import { env } from "../../config/env.js";
import { getCustomerProfile } from "../../modules/customers/customer.service.js";
import { listProductPosts } from "../../modules/products/product-post.service.js";
import {
  getAvailability,
  getCurrentProductFile,
  getProductIncludingArchived,
  getProductOrThrow,
  listAdminProducts,
  listVariants,
} from "../../modules/products/product.service.js";
import { getStockSummary } from "../../modules/stock/stock.service.js";
import type { View } from "../types.js";
import { productAdminView, productListView } from "../ui/admin.ui.js";
import { withNotice, type Notice } from "../ui/common.js";
import { customerProfileView } from "../ui/customer.ui.js";

export async function productAdminScreen(productId: string, notice?: Notice): Promise<View> {
  const [product, stock, file, posts, variants] = await Promise.all([
    getProductOrThrow(productId),
    getStockSummary(productId),
    getCurrentProductFile(productId),
    listProductPosts(productId),
    listVariants(productId, false),
  ]);
  const main = product.variantOfId ? await getProductIncludingArchived(product.variantOfId).catch(() => null) : null;
  const links = posts.map((p) => ({
    channelId: p.channelId,
    url: `https://discord.com/channels/${env.DISCORD_GUILD_ID}/${p.channelId}/${p.messageId}`,
  }));
  return withNotice(productAdminView(product, stock, file, links, { names: variants.map((v) => v.name), mainName: main?.name ?? null }), notice);
}

export async function productListScreen(categoryId?: string, notice?: Notice): Promise<View> {
  const products = await listAdminProducts(categoryId);
  return withNotice(productListView(products, await getAvailability(products)), notice);
}

export async function customerScreen(client: Client, discordId: string, notice?: Notice): Promise<View> {
  const [profile, discordUser] = await Promise.all([
    getCustomerProfile(discordId),
    client.users.fetch(discordId).catch(() => null),
  ]);
  const username = discordUser?.username ?? profile.user?.username ?? discordId;
  return withNotice(customerProfileView(profile, { username, avatarUrl: discordUser?.displayAvatarURL({ size: 128 }) ?? null }), notice);
}
