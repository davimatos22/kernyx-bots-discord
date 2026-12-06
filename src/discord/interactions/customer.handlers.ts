// Ficha do cliente e bloqueio de compras (equipe).
import type { ButtonInteraction, Client, ModalSubmitInteraction, StringSelectMenuInteraction } from "discord.js";
import { prisma } from "../../database/client.js";
import { blockUser, unblockUser, type DiscordUserRef } from "../../modules/users/user.service.js";
import { FIELD } from "../custom-ids.js";
import { requireStaff } from "../permissions.js";
import { openView } from "../respond.js";
import { customerScreen } from "../screens/admin.screens.js";
import { orderScreen } from "../screens/order.screens.js";
import type { ComponentHandler } from "../types.js";
import { blockCustomerModal } from "../ui/modals.js";

/** Nome para o registro: o do Discord ou, se a conta sumiu, o que já estava guardado (nunca troca pelo ID). */
export async function customerRef(client: Client, discordId: string): Promise<DiscordUserRef> {
  const user = await client.users.fetch(discordId).catch(() => null);
  const stored = user ? null : await prisma.user.findUnique({ where: { discordId }, select: { username: true } });
  return { discordId, username: user?.username ?? stored?.username ?? discordId };
}

export const customerView: ComponentHandler<ButtonInteraction> = async (i, [discordId = ""]) => {
  await requireStaff(i);
  await openView(i, () => customerScreen(i.client, discordId));
};

/** Abre o formulário com o motivo do bloqueio (precisa ser a primeira resposta). */
export const customerBlock: ComponentHandler<ButtonInteraction> = async (i, [discordId = ""]) => {
  await requireStaff(i);
  await i.showModal(blockCustomerModal(discordId));
};

export const customerBlockSubmit: ComponentHandler<ModalSubmitInteraction> = async (i, [discordId = ""]) => {
  await requireStaff(i);
  await openView(i, async () => {
    await blockUser(await customerRef(i.client, discordId), i.fields.getTextInputValue(FIELD.blockReason) || null, i.user.id);
    return customerScreen(i.client, discordId, { kind: "success", text: "🚫 Cliente bloqueado: ele não consegue mais finalizar compras." });
  });
};

export const customerUnblock: ComponentHandler<ButtonInteraction> = async (i, [discordId = ""]) => {
  await requireStaff(i);
  await openView(i, async () => {
    await unblockUser(await customerRef(i.client, discordId), i.user.id);
    return customerScreen(i.client, discordId, { kind: "success", text: "✅ Cliente desbloqueado." });
  });
};

export const customerOrderSelect: ComponentHandler<StringSelectMenuInteraction> = async (i) => {
  await requireStaff(i);
  await openView(i, () => orderScreen(i.values[0] ?? "", { discordId: i.user.id, isStaff: true }));
};
