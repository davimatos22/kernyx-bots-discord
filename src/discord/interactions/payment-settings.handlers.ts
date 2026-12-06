// /config pagamentos: conectar, testar, escolher o modo e desconectar a conta do Mercado Pago.
// Só administradores da loja. Nenhum token passa pelo Discord: o botão "Conectar" leva ao site do
// Kernyx com um link assinado (vale 15 minutos e só serve para esta loja e esta pessoa).
import type { ButtonInteraction, ModalSubmitInteraction } from "discord.js";
import { env, mercadoPagoConfig } from "../../config/env.js";
import { signToken } from "../../lib/crypto.js";
import { prisma } from "../../database/client.js";
import { BusinessRuleError } from "../../lib/errors.js";
import {
  disconnectAccount,
  getCurrentIntegration,
  getPaymentSetup,
  setPaymentMode,
  testConnection,
} from "../../modules/payments/provider.service.js";
import { buildPixPayload } from "../../modules/payments/pix-code.js";
import {
  isPixKeyType,
  manualPixConfig,
  maskPixKey,
  normalizeMerchantCity,
  normalizeMerchantName,
  normalizePixKey,
} from "../../modules/payments/pix-key.js";
import { getSettings } from "../../modules/settings/settings.service.js";
import { savePixKey } from "../actions/settings.js";
import { FIELD } from "../custom-ids.js";
import { requireAdmin } from "../permissions.js";
import { openView, type ViewInteraction } from "../respond.js";
import type { ComponentHandler, View } from "../types.js";
import { withNotice, type Notice } from "../ui/common.js";
import { pixKeyModal } from "../ui/modals.js";
import { pixQrAttachment } from "../ui/payment.ui.js";
import { disconnectConfirmView, paymentSettingsView, pixPreviewCard } from "../ui/payment-settings.ui.js";
import { hexToColor } from "../ui/theme.js";

/** Validade do link de conexão (segundos). */
export const CONNECT_LINK_TTL = 15 * 60;


/** Link para conectar a conta no site do Kernyx, preso a esta loja e a quem clicou. */
export function connectLink(i: { user: { id: string }; guildId: string | null }): string | null {
  const config = mercadoPagoConfig();
  if (!config?.publicUrl || !i.guildId) return null;
  const token = signToken({ tenant: env.TENANT_ID, user: i.user.id, guild: i.guildId }, CONNECT_LINK_TTL);
  return `${config.publicUrl}/mp/conectar?t=${encodeURIComponent(token)}`;
}

export async function paymentSettingsScreen(i: ViewInteraction, notice?: Notice): Promise<View> {
  const [setup, settings, pix] = await Promise.all([getPaymentSetup(), getSettings(), manualPixConfig()]);
  const view = paymentSettingsView({
    color: hexToColor(settings.storeColor),
    mode: setup.mode,
    state: setup.state,
    integration: setup.integration,
    connectUrl: connectLink(i),
    pix: pix ? { keyHint: maskPixKey(pix.key), name: pix.merchantName, city: pix.merchantCity, fromFile: pix.source === "arquivo" } : null,
  });
  return withNotice(view, notice);
}

async function adminScreen(i: ButtonInteraction, build: () => Promise<View>): Promise<void> {
  await requireAdmin(i);
  await openView(i, build);
}

export const paymentSettingsRefresh: ComponentHandler<ButtonInteraction> = (i) => adminScreen(i, () => paymentSettingsScreen(i));

export const paymentSettingsTest: ComponentHandler<ButtonInteraction> = (i) =>
  adminScreen(i, async () => {
    const result = await testConnection(i.user.id);
    return paymentSettingsScreen(i, {
      kind: result.ok ? "success" : "warning",
      text: result.ok
        ? `🧪 ${result.message}\n-# Gerei um PIX de R$ 1,00 e cancelei na hora: ninguém foi cobrado.`
        : `🧪 ${result.message}`,
    });
  });

export const paymentSettingsMode: ComponentHandler<ButtonInteraction> = (i, [mode = ""]) =>
  adminScreen(i, async () => {
    if (mode !== "pix_manual" && mode !== "mercado_pago") throw new BusinessRuleError("Opção inválida.");
    await setPaymentMode(mode, i.user.id);
    return paymentSettingsScreen(i, {
      kind: "success",
      text:
        mode === "mercado_pago"
          ? "⚡ Pronto! Os próximos pedidos saem pelo Mercado Pago e são confirmados sozinhos."
          : "💠 Os próximos pedidos voltam a usar o PIX manual (a equipe confere).",
    });
  });

export const paymentSettingsDisconnect: ComponentHandler<ButtonInteraction> = (i) =>
  adminScreen(i, async () => {
    const [integration, settings] = await Promise.all([getCurrentIntegration(), getSettings()]);
    if (!integration) return paymentSettingsScreen(i, { kind: "info", text: "Nenhuma conta conectada." });
    const pendingOrders = await prisma.order.count({ where: { paymentIntegrationId: integration.id, status: "PENDING" } });
    return disconnectConfirmView({ color: hexToColor(settings.storeColor), accountName: integration.accountName, pendingOrders });
  });

export const paymentSettingsDisconnectConfirm: ComponentHandler<ButtonInteraction> = (i) =>
  adminScreen(i, async () => {
    const { pendingOrders } = await disconnectAccount(i.user.id);
    return paymentSettingsScreen(i, {
      kind: "success",
      text:
        "🔌 Conta desconectada. A loja voltou para o PIX manual." +
        (pendingOrders > 0 ? `\n${pendingOrders} pedido(s) que já esperavam PIX continuam sendo conferidos com a conta antiga.` : ""),
    });
  });

/** Abre o formulário da chave PIX (precisa ser a primeira resposta). */
export const paymentSettingsPix: ComponentHandler<ButtonInteraction> = async (i) => {
  await requireAdmin(i);
  await i.showModal(pixKeyModal(await getSettings()));
};

/**
 * Salva a chave PIX do modo manual. A chave é conferida (CPF/CNPJ com dígito, e-mail, celular com DDD
 * ou chave aleatória), a equipe é avisada e a tela mostra um QR de R$ 1,00 para conferir o nome no banco.
 */
export const paymentSettingsPixSubmit: ComponentHandler<ModalSubmitInteraction> = async (i) => {
  await requireAdmin(i);
  await openView(i, async () => {
    const type = i.fields.getStringSelectValues(FIELD.pixKeyType)[0] ?? "";
    if (!isPixKeyType(type)) throw new BusinessRuleError("Escolha o tipo da chave.");
    const key = normalizePixKey(type, i.fields.getTextInputValue(FIELD.pixKey));
    const name = normalizeMerchantName(i.fields.getTextInputValue(FIELD.pixName));
    const city = normalizeMerchantCity(i.fields.getTextInputValue(FIELD.pixCity));

    const { changed } = await savePixKey(i.client, { type, key, name, city }, i.user.id);

    // QR de R$ 1,00 só para conferir: o app do banco mostra o nome de quem recebe.
    const preview = await pixQrAttachment(
      buildPixPayload({ key, merchantName: name, merchantCity: city, amountCents: 100, txid: "TESTEKERNYX", description: "Teste de chave" }),
      "teste-da-chave",
    );
    const screen = await paymentSettingsScreen(i, {
      kind: "success",
      text: changed ? "💠 Chave PIX salva! Os próximos pedidos já usam ela." : "💠 Nada mudou: a chave já era essa.",
    });
    const { storeColor } = await getSettings();
    return { components: [...screen.components, pixPreviewCard(hexToColor(storeColor), preview.name ?? "teste-da-chave.png")], files: [preview] };
  });
};
