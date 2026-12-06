// Formulário de mensagens da loja (/config mensagens).
import type { ModalSubmitInteraction } from "discord.js";
import { setStoreMessages } from "../actions/settings.js";
import { FIELD } from "../custom-ids.js";
import { requireAdmin } from "../permissions.js";
import { openView } from "../respond.js";
import { homeScreen } from "../screens/shop.screens.js";
import type { ComponentHandler } from "../types.js";
import { withNotice } from "../ui/common.js";

export const configMessagesSubmit: ComponentHandler<ModalSubmitInteraction> = async (i) => {
  await requireAdmin(i);
  await openView(i, async () => {
    const { refreshed } = await setStoreMessages(
      i.client,
      {
        title: i.fields.getTextInputValue(FIELD.storeTitle),
        description: i.fields.getTextInputValue(FIELD.storeDescription),
        footer: i.fields.getTextInputValue(FIELD.storeFooter),
        color: i.fields.getTextInputValue(FIELD.storeColor),
        imageUrl: i.fields.getTextInputValue(FIELD.storeImageUrl),
      },
      i.user.id,
    );

    return withNotice(await homeScreen(), {
      kind: "success",
      text: `✅ Mensagens atualizadas.${refreshed ? " O painel publicado também foi atualizado." : ""}\nPré-visualização:`,
    });
  });
};
