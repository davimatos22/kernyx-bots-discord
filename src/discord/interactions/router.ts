// Encaminha cada botão/menu/formulário para a função certa, usando o customId.
import type { ButtonInteraction, ModalSubmitInteraction, StringSelectMenuInteraction } from "discord.js";
import { logger } from "../../lib/logger.js";
import { parseCustomId } from "../custom-ids.js";
import { handleCartChannelClose } from "../cart-channels.js";
import { handleOrderChannelClose } from "../order-channels.js";
import { rolePanelSubmit, rolePanelToggle } from "../role-panels.js";
import { stockAlertToggle } from "../shop-reminders.js";
import { giveawayJoin } from "../giveaways.js";
import { messageView } from "../ui/common.js";
import type { ComponentHandler } from "../types.js";
import { openView } from "../respond.js";
import * as activation from "./activation.handlers.js";
import * as admin from "./admin.handlers.js";
import * as cart from "./cart.handlers.js";
import * as config from "./config.handlers.js";
import * as customer from "./customer.handlers.js";
import * as order from "./order.handlers.js";
import * as panel from "./panel.handlers.js";
import * as paymentSettings from "./payment-settings.handlers.js";
import * as payment from "./payment.handlers.js";
import * as review from "./review.handlers.js";
import * as security from "./security.handlers.js";
import * as shop from "./shop.handlers.js";
import * as stores from "./stores.handlers.js";
import * as ticket from "./ticket.handlers.js";

const buttons: Record<string, ComponentHandler<ButtonInteraction>> = {
  "shop:home": shop.shopHome,
  "shop:browse": shop.shopBrowse,
  "shop:cat": shop.shopCategory,
  "shop:prod": shop.shopProduct,
  "shop:search": shop.shopSearch,

  "cart:view": cart.cartView,
  "cart:add": cart.cartAdd,
  "cart:buy": cart.cartBuyNow,
  "cart:qty": cart.cartQuantityModal,
  "cart:inc": cart.cartIncrement,
  "cart:dec": cart.cartDecrement,
  "cart:remove": cart.cartRemove,
  "cart:clear": cart.cartClear,
  "cart:clearyes": cart.cartClearConfirm,
  "cart:checkout": cart.cartCheckout,
  "cart:confirm": cart.cartConfirm,
  "cart:coupon": cart.cartCouponModal,
  "cart:couponrm": cart.cartCouponRemove,

  "cartch:close": handleCartChannelClose,
  "orderch:close": handleOrderChannelClose,
  "stock:notify": stockAlertToggle,
  "giveaway:join": giveawayJoin,

  "orders:list": order.ordersList,
  "order:detail": order.orderDetail,
  "order:cancel": order.orderCancel,
  "order:cancelyes": order.orderCancelConfirm,
  "order:pixcode": order.orderPixCode,
  "order:paid": order.orderPaid,
  "order:delivery": order.orderDelivery,
  "order:check": order.orderCheck,

  "pay:ok": payment.paymentApprove,
  "pay:no": payment.paymentReject,
  "pay:noyes": payment.paymentRejectConfirm,
  "pay:review": payment.paymentReview,
  "pay:delivered": payment.paymentDelivered,
  "pay:open": payment.paymentOpen,
  "pay:recover": payment.orderRecover,
  "pay:recoveryes": payment.orderRecoverConfirm,
  "pay:refund": payment.orderRefund,
  "pay:resend": payment.orderResend,

  "cust:view": customer.customerView,
  "cust:block": customer.customerBlock,
  "cust:unblock": customer.customerUnblock,

  "ticket:open": ticket.ticketOpen,
  "ticket:claim": ticket.ticketClaim,
  "ticket:close": ticket.ticketClose,
  "ticket:closeyes": ticket.ticketCloseConfirm,

  "review:rate": review.reviewRate,
  "review:hide": review.reviewHide,

  "verify:start": security.verifyStart,
  "verify:answer": security.verifyAnswer,
  "bkp:preview": security.backupPreview,
  "bkp:restore": security.backupRestore,
  "roles:toggle": rolePanelToggle,

  "paycfg:refresh": paymentSettings.paymentSettingsRefresh,
  "paycfg:soon": paymentSettings.paymentSettingsRefresh,
  "paycfg:test": paymentSettings.paymentSettingsTest,
  "paycfg:pix": paymentSettings.paymentSettingsPix,
  "paycfg:mode": paymentSettings.paymentSettingsMode,
  "paycfg:disconnect": paymentSettings.paymentSettingsDisconnect,
  "paycfg:disconnectyes": paymentSettings.paymentSettingsDisconnectConfirm,

  "panel:period": panel.panelPeriod,
  "panel:queue": panel.panelQueue,
  "panel:export": panel.panelExport,
  "act:open": activation.activationOpen,
  "act:stage": activation.activationStage,
  "act:note": activation.activationNote,
  "act:guild": activation.activationGuild,
  "store:open": stores.storeOpen,
  "store:list": stores.storeList,
  "store:suspend": stores.storeSuspend,
  "store:reinstate": stores.storeReinstate,

  "adm:prod": admin.adminProduct,
  "adm:list": admin.adminProductList,
  "adm:new": admin.adminProductNew,
  "adm:edit": admin.adminProductEdit,
  "adm:photo": admin.adminProductImage,
  "adm:toggle": admin.adminProductToggle,
  "adm:stock": admin.adminProductStock,
  "adm:desc": admin.adminProductDescription,
  "adm:content": admin.adminProductContent,
  "adm:file": admin.adminProductFile,
  "adm:role": admin.adminProductRole,
  "adm:variants": admin.adminProductVariants,
  "adm:announce": admin.adminProductAnnounce,
  "adm:remove": admin.adminProductRemove,
  "adm:removeyes": admin.adminProductRemoveConfirm,
};

const selects: Record<string, ComponentHandler<StringSelectMenuInteraction>> = {
  "shop:catsel": shop.shopCategorySelect,
  "shop:prodsel": shop.shopProductSelect,
  "cart:manage": cart.cartManageSelect,
  "cart:variant": cart.cartVariantSelect,
  "orders:sel": order.ordersSelect,
  "panel:order": panel.panelOrderSelect,
  "act:select": activation.activationSelect,
  "store:select": stores.storeSelect,
  "cust:order": customer.customerOrderSelect,
  "adm:listsel": admin.adminProductSelect,
};

const modals: Record<string, ComponentHandler<ModalSubmitInteraction>> = {
  "shop:searchsend": shop.shopSearchSubmit,
  "cart:qtyset": cart.cartQuantitySubmit,
  "cart:couponset": cart.cartCouponSubmit,
  "order:paidsend": order.orderPaidSubmit,
  "pay:refundsend": payment.orderRefundSubmit,
  "cust:blocksend": customer.customerBlockSubmit,
  "ticket:create": ticket.ticketCreate,
  "act:notesend": activation.activationNoteSubmit,
  "act:guildsend": activation.activationGuildSubmit,
  "store:suspendsend": stores.storeSuspendSubmit,
  "review:send": review.reviewSubmit,
  "adm:newsend": admin.adminProductNewSubmit,
  "adm:editsend": admin.adminProductEditSubmit,
  "adm:photosend": admin.adminProductImageSubmit,
  "adm:stocksend": admin.adminProductStockSubmit,
  "adm:filesend": admin.adminProductFileSubmit,
  "adm:rolesend": admin.adminProductRoleSubmit,
  "adm:variantsend": admin.adminProductVariantsSubmit,
  "adm:announcesend": admin.adminProductAnnounceSubmit,
  "admin:desc": admin.adminDescriptionSubmit,
  "admin:content": admin.adminContentSubmit,
  "admin:keys": admin.adminKeysSubmit,
  "config:messages": config.configMessagesSubmit,
  "verify:answersend": security.verifyAnswerSubmit,
  "roles:create": rolePanelSubmit,
  "paycfg:pixsend": paymentSettings.paymentSettingsPixSubmit,
};

/**
 * Ações de cliente que também funcionam na DM (a partir das mensagens que o bot
 * mandou: PIX do pedido e avaliação). Ações da equipe nunca funcionam na DM.
 */
const DM_AREAS = new Set(["shop", "cart", "orders", "order"]);
// act:guild e act:guildsend: o cliente informa o servidor do bot pela mensagem de ativação (o handler confere o dono).
const DM_KEYS = new Set(["review:rate", "review:send", "ticket:open", "act:guild", "act:guildsend"]);

export function isAllowedInDm(customId: string): boolean {
  const { key } = parseCustomId(customId);
  return DM_AREAS.has(key.split(":")[0] ?? "") || DM_KEYS.has(key);
}

async function unknown(interaction: ButtonInteraction | StringSelectMenuInteraction | ModalSubmitInteraction) {
  logger.warn({ customId: interaction.customId }, "Interação desconhecida recebida.");
  await openView(interaction, async () =>
    messageView("warning", "Este botão não está mais disponível. Use /loja para abrir a loja novamente."),
  );
}

export async function routeButton(interaction: ButtonInteraction): Promise<void> {
  const { key, args } = parseCustomId(interaction.customId);
  const handler = buttons[key];
  return handler ? handler(interaction, args) : unknown(interaction);
}

export async function routeSelect(interaction: StringSelectMenuInteraction): Promise<void> {
  const { key, args } = parseCustomId(interaction.customId);
  const handler = selects[key];
  return handler ? handler(interaction, args) : unknown(interaction);
}

export async function routeModal(interaction: ModalSubmitInteraction): Promise<void> {
  const { key, args } = parseCustomId(interaction.customId);
  const handler = modals[key];
  return handler ? handler(interaction, args) : unknown(interaction);
}
