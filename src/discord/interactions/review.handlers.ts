// Avaliações: o cliente dá a nota pela DM; a equipe pode ocultar pelo canal de logs.
import type { ButtonInteraction, ModalSubmitInteraction } from "discord.js";
import { BusinessRuleError, PermissionError } from "../../lib/errors.js";
import { getOrderById } from "../../modules/orders/order.service.js";
import { createReview, hasReview, hideReview, setReviewMessage } from "../../modules/reviews/review.service.js";
import { getSettings } from "../../modules/settings/settings.service.js";
import { FIELD } from "../custom-ids.js";
import { sendToChannel, sendToStaffChannel } from "../notify.js";
import { requireStaff } from "../permissions.js";
import { deferAsUpdate, viewPayload, viewPayloadKeepingFiles } from "../respond.js";
import type { ComponentHandler } from "../types.js";
import { reviewModal } from "../ui/modals.js";
import { publicReviewView, reviewThanksView, staffReviewView } from "../ui/review.ui.js";

/** Clique numa estrela: abre o formulário com comentário opcional. */
export const reviewRate: ComponentHandler<ButtonInteraction> = async (i, [orderId = "", rating = "5"]) => {
  const order = await getOrderById(orderId);
  if (order.user.discordId !== i.user.id) throw new PermissionError("🔒 Este pedido não é seu.");
  if (await hasReview(orderId)) throw new BusinessRuleError("Você já avaliou este pedido. Obrigado! 💚");
  await i.showModal(reviewModal(orderId, Number.parseInt(rating, 10) || 5));
};

export const reviewSubmit: ComponentHandler<ModalSubmitInteraction> = async (i, [orderId = "", rating = "5"]) => {
  // Edita a própria DM (troca as estrelas pelo agradecimento). Erros aparecem à parte.
  await deferAsUpdate(i);
  const review = await createReview(orderId, i.user.id, {
    rating: Number.parseInt(rating, 10),
    comment: i.fields.getTextInputValue(FIELD.reviewComment) || null,
  });

  const { reviewsChannelId } = await getSettings();
  const published = reviewsChannelId ? await sendToChannel(i.client, reviewsChannelId, publicReviewView(review)) : null;
  if (published) await setReviewMessage(review.id, published.id);
  await sendToStaffChannel(i.client, staffReviewView(review));

  await i.editReply(viewPayload(reviewThanksView(review.rating, Boolean(published))));
};

/** Equipe oculta uma avaliação: some do canal público e das médias. */
export const reviewHide: ComponentHandler<ButtonInteraction> = async (i, [reviewId = ""]) => {
  await requireStaff(i);
  await deferAsUpdate(i);
  const review = await hideReview(reviewId, i.user.id);
  const { reviewsChannelId } = await getSettings();
  if (reviewsChannelId && review.messageId) {
    const channel = await i.client.channels.fetch(reviewsChannelId).catch(() => null);
    if (channel?.isTextBased() && !channel.isDMBased()) {
      await channel.messages.delete(review.messageId).catch(() => undefined);
    }
  }
  await i.editReply(viewPayloadKeepingFiles(staffReviewView(review, i.user.id)));
};
