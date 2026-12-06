// Anúncios públicos de produtos: publica no canal escolhido e mantém
// preço, foto e estoque atualizados sozinhos.
import { MessageFlags, type Client } from "discord.js";
import { logger } from "../lib/logger.js";
import { audit, registerAuditSink } from "../modules/audit/audit.service.js";
import { AuditType } from "../modules/audit/audit.types.js";
import {
  forgetProductPost,
  listProductPosts,
  saveProductPost,
  type PostMention,
} from "../modules/products/product-post.service.js";
import {
  availabilityOf,
  getAvailability,
  getProductAvailability,
  getProductIncludingArchived,
  listVariants,
  getProductOrThrow,
} from "../modules/products/product.service.js";
import { currentPriceCents } from "../modules/products/pricing.js";
import { planProductIds } from "../modules/activations/activation.service.js";
import { getProductRatings } from "../modules/reviews/review.service.js";
import { getSettings } from "../modules/settings/settings.service.js";
import { formatBRL } from "../utils/money.js";
import { isGoneError } from "./discord-errors.js";
import { BANNER_FILE, bannerAttachment } from "./branding.js";
import { viewPayload } from "./respond.js";
import { getWritableChannel } from "./store-panel.js";
import type { View } from "./types.js";
import { PLAN_DEADLINE_NOTICE } from "./ui/activation.ui.js";
import { productPostView } from "./ui/catalog.ui.js";
import { hexToColor } from "./ui/theme.js";

/** Monta o anúncio com os dados atuais do produto. */
export async function productPostScreen(productId: string, mention: PostMention | null = null): Promise<View> {
  const product = await getProductIncludingArchived(productId);
  const [available, ratings, settings, variants, plans] = await Promise.all([
    getProductAvailability(product),
    getProductRatings([product.id]),
    getSettings(),
    listVariants(product.id),
    planProductIds([productId]),
  ]);
  const variantAvailability = await getAvailability(variants);
  const onSale = product.active && !product.archivedAt && product.category?.active === true;
  // Sem foto do produto, o anúncio ganha um banner com o nome e o preço.
  const banner = product.imageUrl
    ? null
    : bannerAttachment({
        label: product.category?.name ?? "Produto",
        title: product.name,
        subtitle: formatBRL(currentPriceCents(product)),
        footer: "PIX · Compre direto pelo botão abaixo",
        accent: settings.storeColor,
      });
  const view = productPostView({
    product,
    available,
    rating: ratings.get(product.id),
    color: hexToColor(settings.storeColor),
    onSale,
    mention,
    fallbackImageUrl: banner ? `attachment://${BANNER_FILE}` : null,
    variants: variants.map((v) => ({ product: v, available: availabilityOf(variantAvailability, v.id) })),
    deadlineNotice: plans.has(product.id) ? PLAN_DEADLINE_NOTICE : null,
  });
  return banner ? { ...view, files: [banner] } : view;
}

export async function publishProductPost(
  client: Client,
  input: { productId: string; channelId: string; mention: PostMention | null; actorId: string },
): Promise<{ url: string }> {
  const channel = await getWritableChannel(client, input.channelId);
  const view = await productPostScreen(input.productId, input.mention);
  const message = await channel.send({
    components: view.components,
    files: view.files ?? [],
    flags: MessageFlags.IsComponentsV2,
    allowedMentions: input.mention ? { parse: ["everyone"] } : { parse: [] },
  });
  await saveProductPost({
    productId: input.productId,
    channelId: channel.id,
    messageId: message.id,
    mention: input.mention,
    createdBy: input.actorId,
  });
  const product = await getProductOrThrow(input.productId);
  await audit({
    type: AuditType.ProductAnnounced,
    actorId: input.actorId,
    targetType: "product",
    targetId: input.productId,
    summary: `Produto "${product.name}" anunciado em <#${channel.id}>.`,
  });
  return { url: message.url };
}

/** Última versão enviada de cada anúncio: evita editar mensagens que não mudaram. */
const lastSent = new Map<string, string>();

/** Atualiza todos os anúncios. Anúncios apagados no Discord são esquecidos. */
export async function refreshProductPosts(client: Client): Promise<void> {
  for (const post of await listProductPosts()) {
    try {
      const view = await productPostScreen(post.productId, post.mention as PostMention | null);
      const json = JSON.stringify(view.components.map((c) => c.toJSON()));
      if (lastSent.get(post.id) === json) continue;

      const channel = await client.channels.fetch(post.channelId).catch((err: unknown) => {
        if (isGoneError(err)) return null;
        throw err;
      });
      if (!channel?.isTextBased() || channel.isDMBased()) {
        await forgetProductPost(post.messageId);
        continue;
      }
      await channel.messages.edit(post.messageId, { ...viewPayload(view), allowedMentions: { parse: [] } });
      lastSent.set(post.id, json);
    } catch (err) {
      if (isGoneError(err)) {
        await forgetProductPost(post.messageId);
        lastSent.delete(post.id);
      } else {
        logger.warn({ err, postId: post.id }, "Não foi possível atualizar um anúncio de produto.");
      }
    }
  }
}

/** Eventos que mudam o que aparece nos anúncios (preço, foto, estoque, nota). */
const POST_EVENTS = /^(product\.|category\.|stock\.|order\.(created|cancelled|expired|failed|recovered|refunded)|review\.)/;
const REFRESH_DELAY_MS = 15_000;

/** Atualiza os anúncios automaticamente, no máximo uma vez a cada 15 segundos. */
export function registerProductPostsAutoRefresh(client: Client): void {
  let timer: NodeJS.Timeout | null = null;
  registerAuditSink(async (event) => {
    if (!POST_EVENTS.test(event.type) || timer) return;
    timer = setTimeout(() => {
      timer = null;
      refreshProductPosts(client).catch((err: unknown) => logger.warn({ err }, "Falha ao atualizar os anúncios."));
    }, REFRESH_DELAY_MS);
    timer.unref();
  });
}
