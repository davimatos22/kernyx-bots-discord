// Ativação dos planos da loja oficial. Equipe: abrir, mudar a etapa e anotar. Cliente: informar o servidor.
import type { ButtonInteraction, ModalSubmitInteraction, StringSelectMenuInteraction } from "discord.js";
import { BusinessRuleError, PermissionError, ValidationError } from "../../lib/errors.js";
import {
  getActivationWithOrder,
  isActivationOpen,
  isActivationStage,
  setActivationNote,
} from "../../modules/activations/activation.service.js";
import { activationScreen, applyActivationStage, informActivationGuild } from "../activations.js";
import { FIELD } from "../custom-ids.js";
import { requestReviewIfDelivered } from "../deliveries.js";
import { requireStaff } from "../permissions.js";
import { openView, type ViewInteraction } from "../respond.js";
import type { ComponentHandler, View } from "../types.js";
import { activationGuildModal, activationNoteModal } from "../ui/activation.ui.js";

async function staffView(i: ViewInteraction, build: () => Promise<View>): Promise<void> {
  await requireStaff(i);
  await openView(i, build);
}

export const activationOpen: ComponentHandler<ButtonInteraction> = (i, [orderId = ""]) => staffView(i, () => activationScreen(orderId));

export const activationSelect: ComponentHandler<StringSelectMenuInteraction> = (i) =>
  staffView(i, () => activationScreen(i.values[0] ?? ""));

export const activationStage: ComponentHandler<ButtonInteraction> = (i, [orderId = "", stage = ""]) =>
  staffView(i, async () => {
    if (!isActivationStage(stage)) throw new ValidationError("Etapa inválida.");
    const { view, order } = await applyActivationStage(i.client, orderId, stage, i.user.id);
    // Plano ativado: agora sim o cliente recebe o pedido de avaliação.
    if (stage === "ACTIVATED") await requestReviewIfDelivered(i.client, order);
    return view;
  });

export const activationNote: ComponentHandler<ButtonInteraction> = async (i, [orderId = ""]) => {
  await requireStaff(i);
  await i.showModal(activationNoteModal(await getActivationWithOrder(orderId)));
};

export const activationNoteSubmit: ComponentHandler<ModalSubmitInteraction> = (i, [orderId = ""]) =>
  staffView(i, async () => {
    await setActivationNote(orderId, i.fields.getTextInputValue(FIELD.activationNote), i.user.id);
    return activationScreen(orderId, { kind: "success", text: "📝 Observação salva." });
  });

/** Cliente: formulário para informar o servidor onde o bot vai ficar (só o dono do pedido). */
export const activationGuild: ComponentHandler<ButtonInteraction> = async (i, [orderId = ""]) => {
  const activation = await getActivationWithOrder(orderId);
  if (activation.order.user.discordId !== i.user.id) throw new PermissionError("🔒 Este pedido não é seu.");
  if (!isActivationOpen(activation)) {
    throw new BusinessRuleError(
      activation.status === "CANCELLED"
        ? "Esta ativação foi cancelada: o pedido foi reembolsado."
        : "Seu plano já foi ativado. Para mudar o bot de servidor, fale com a equipe pelo ticket.",
    );
  }
  await i.showModal(activationGuildModal(activation));
};

export const activationGuildSubmit: ComponentHandler<ModalSubmitInteraction> = (i, [orderId = ""]) =>
  openView(i, () => informActivationGuild(i.client, orderId, i.fields.getTextInputValue(FIELD.activationGuild), i.user.id));
