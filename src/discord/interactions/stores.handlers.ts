// Central do Kernyx: ficha das lojas dos clientes e suspensão por uso indevido (só administradores).
import type { ButtonInteraction, Interaction, ModalSubmitInteraction, StringSelectMenuInteraction } from "discord.js";
import { isCentral } from "../../config/env.js";
import { BusinessRuleError } from "../../lib/errors.js";
import { getTenantSuspension } from "../../modules/tenants/tenant-suspension.js";
import { reinstateStore, suspendStore, tenantOrFail } from "../actions/stores.js";
import { FIELD } from "../custom-ids.js";
import { requireAdmin } from "../permissions.js";
import { openView } from "../respond.js";
import { storeScreen, tenantsScreen } from "../screens/stores.screens.js";
import type { ComponentHandler } from "../types.js";
import { storeSuspendModal } from "../ui/stores.ui.js";

async function requireCentralAdmin(i: Interaction): Promise<void> {
  if (!isCentral()) throw new BusinessRuleError("Esta opção só existe na loja do Kernyx.");
  await requireAdmin(i);
}

export const storeOpen: ComponentHandler<ButtonInteraction> = async (i, [tenantId = ""]) => {
  await requireCentralAdmin(i);
  await openView(i, () => storeScreen(tenantId));
};

export const storeSelect: ComponentHandler<StringSelectMenuInteraction> = async (i) => {
  await requireCentralAdmin(i);
  await openView(i, () => storeScreen(i.values[0] ?? ""));
};

export const storeList: ComponentHandler<ButtonInteraction> = async (i) => {
  await requireCentralAdmin(i);
  await openView(i, () => tenantsScreen());
};

export const storeSuspend: ComponentHandler<ButtonInteraction> = async (i, [tenantId = ""]) => {
  await requireCentralAdmin(i);
  const tenant = tenantOrFail(tenantId);
  if (await getTenantSuspension(tenant.id)) throw new BusinessRuleError("Esta loja já está suspensa.");
  await i.showModal(storeSuspendModal(tenant));
};

export const storeSuspendSubmit: ComponentHandler<ModalSubmitInteraction> = async (i, [tenantId = ""]) => {
  await requireCentralAdmin(i);
  await openView(i, async () => {
    const text = await suspendStore(i.client, tenantId, i.fields.getTextInputValue(FIELD.suspensionReason), i.user.id);
    return storeScreen(tenantId, { kind: "success", text: `🚫 ${text}` });
  });
};

export const storeReinstate: ComponentHandler<ButtonInteraction> = async (i, [tenantId = ""]) => {
  await requireCentralAdmin(i);
  await openView(i, async () => {
    const text = await reinstateStore(i.client, tenantId, i.user.id);
    return storeScreen(tenantId, { kind: "success", text: `✅ ${text}` });
  });
};
