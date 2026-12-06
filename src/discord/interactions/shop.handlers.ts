// Navegação pela vitrine (categorias → produtos → detalhes) e busca.
import type { ButtonInteraction, ModalSubmitInteraction, StringSelectMenuInteraction } from "discord.js";
import { FIELD } from "../custom-ids.js";
import { openView } from "../respond.js";
import { categoriesScreen, categoryScreen, homeScreen, productScreen, searchScreen } from "../screens/shop.screens.js";
import type { ComponentHandler } from "../types.js";
import { searchModal } from "../ui/modals.js";

export const shopHome: ComponentHandler<ButtonInteraction> = (i) => openView(i, homeScreen);

export const shopBrowse: ComponentHandler<ButtonInteraction> = (i, [page = "0"]) =>
  openView(i, () => categoriesScreen(Number.parseInt(page, 10) || 0));

export const shopCategorySelect: ComponentHandler<StringSelectMenuInteraction> = (i) =>
  openView(i, () => categoryScreen(i.values[0] ?? "", 0));

export const shopCategory: ComponentHandler<ButtonInteraction> = (i, [categoryId = "", page = "0"]) =>
  openView(i, () => categoryScreen(categoryId, Number.parseInt(page, 10) || 0));

export const shopProductSelect: ComponentHandler<StringSelectMenuInteraction> = (i) =>
  openView(i, () => productScreen(i.values[0] ?? ""));

export const shopProduct: ComponentHandler<ButtonInteraction> = (i, [productId = ""]) =>
  openView(i, () => productScreen(productId));

/** Abre o formulário de busca (precisa ser a primeira resposta). */
export const shopSearch: ComponentHandler<ButtonInteraction> = async (i) => {
  await i.showModal(searchModal());
};

export const shopSearchSubmit: ComponentHandler<ModalSubmitInteraction> = (i) =>
  openView(i, () => searchScreen(i.fields.getTextInputValue(FIELD.search)));
