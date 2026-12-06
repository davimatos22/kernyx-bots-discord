// Identificadores dos botões, menus e formulários (modals).
// Formato: "área:ação:arg1:arg2" — no máximo 100 caracteres (limite do Discord).
// IMPORTANTE: nunca confiamos nesses valores; tudo é revalidado no servidor.

export const CID = {
  shopHome: "shop:home",
  shopBrowse: "shop:browse",
  shopBrowsePage: (page: number) => `shop:browse:${page}`,
  shopCategorySelect: "shop:catsel",
  shopCategory: (categoryId: string, page = 0) => `shop:cat:${categoryId}:${page}`,
  shopProductSelect: "shop:prodsel",
  shopProduct: (productId: string) => `shop:prod:${productId}`,
  shopSearch: "shop:search",
  shopSearchSubmit: "shop:searchsend",

  cartView: "cart:view",
  cartAdd: (productId: string, quantity: number) => `cart:add:${productId}:${quantity}`,
  cartBuyNow: (productId: string) => `cart:buy:${productId}`,
  cartQuantityModal: (productId: string) => `cart:qty:${productId}`,
  cartQuantitySubmit: (productId: string) => `cart:qtyset:${productId}`,
  cartManageSelect: "cart:manage",
  cartVariant: "cart:variant",
  cartItem: (productId: string) => `cart:item:${productId}`,
  cartIncrement: (productId: string) => `cart:inc:${productId}`,
  cartDecrement: (productId: string) => `cart:dec:${productId}`,
  cartRemove: (productId: string) => `cart:remove:${productId}`,
  cartClear: "cart:clear",
  cartClearConfirm: "cart:clearyes",
  cartCheckout: "cart:checkout",
  cartConfirm: "cart:confirm",
  cartCouponModal: (from: "cart" | "checkout") => `cart:coupon:${from}`,
  cartCouponSubmit: (from: "cart" | "checkout") => `cart:couponset:${from}`,
  cartCouponRemove: (from: "cart" | "checkout") => `cart:couponrm:${from}`,

  // Canal de carrinho (área própria: a equipe também pode usar).
  cartChannelClose: "cartch:close",
  orderChannelClose: "orderch:close",
  stockAlert: (productId: string) => `stock:notify:${productId}`,
  giveawayJoin: (giveawayId: string) => `giveaway:join:${giveawayId}`,

  // Cópia de segurança do servidor (Nyx).
  backupPreview: (backupId: string) => `bkp:preview:${backupId}`,
  backupRestore: (backupId: string) => `bkp:restore:${backupId}`,

  // Painel de cargos por botão (Nyx).
  rolePanelSubmit: (channelId: string) => `roles:create:${channelId}`,
  rolePanelToggle: (panelId: string, roleId: string) => `roles:toggle:${panelId}:${roleId}`,

  ordersList: "orders:list",
  ordersSelect: "orders:sel",
  orderDetail: (orderId: string) => `order:detail:${orderId}`,
  orderCancel: (orderId: string) => `order:cancel:${orderId}`,
  orderCancelConfirm: (orderId: string) => `order:cancelyes:${orderId}`,
  orderPixCode: (orderId: string) => `order:pixcode:${orderId}`,
  orderPaid: (orderId: string) => `order:paid:${orderId}`,
  orderPaidSubmit: (orderId: string) => `order:paidsend:${orderId}`,
  orderDelivery: (orderId: string) => `order:delivery:${orderId}`,
  /** Pagamento automático: confere agora no Mercado Pago (cliente ou equipe). */
  orderCheck: (orderId: string) => `order:check:${orderId}`,

  // Equipe: pagamentos e pós-venda (canal de logs, /pedido, /painel ou ficha do cliente).
  paymentApprove: (orderId: string) => `pay:ok:${orderId}`,
  paymentReject: (orderId: string) => `pay:no:${orderId}`,
  paymentRejectConfirm: (orderId: string) => `pay:noyes:${orderId}`,
  paymentReview: (orderId: string) => `pay:review:${orderId}`,
  paymentDelivered: (orderId: string) => `pay:delivered:${orderId}`,
  paymentOpen: (orderId: string) => `pay:open:${orderId}`,
  orderRecover: (orderId: string) => `pay:recover:${orderId}`,
  orderRecoverConfirm: (orderId: string) => `pay:recoveryes:${orderId}`,
  orderRefund: (orderId: string) => `pay:refund:${orderId}`,
  orderRefundSubmit: (orderId: string) => `pay:refundsend:${orderId}`,
  orderResend: (orderId: string) => `pay:resend:${orderId}`,

  // Ficha do cliente e bloqueio.
  customerView: (discordId: string) => `cust:view:${discordId}`,
  customerBlock: (discordId: string) => `cust:block:${discordId}`,
  customerBlockSubmit: (discordId: string) => `cust:blocksend:${discordId}`,
  customerUnblock: (discordId: string) => `cust:unblock:${discordId}`,
  customerOrderSelect: "cust:order",

  // Tickets de suporte. O pedido é opcional ("-" = sem pedido).
  ticketOpen: (orderId?: string) => `ticket:open:${orderId ?? "-"}`,
  ticketCreate: (orderId?: string) => `ticket:create:${orderId ?? "-"}`,
  ticketClaim: (ticketId: string) => `ticket:claim:${ticketId}`,
  ticketClose: (ticketId: string) => `ticket:close:${ticketId}`,
  ticketCloseConfirm: (ticketId: string) => `ticket:closeyes:${ticketId}`,

  // Avaliações (clicadas na DM do cliente).
  reviewRate: (orderId: string, rating: number) => `review:rate:${orderId}:${rating}`,
  reviewSubmit: (orderId: string, rating: number) => `review:send:${orderId}:${rating}`,
  reviewHide: (reviewId: string) => `review:hide:${reviewId}`,

  // Painel da administração (/painel).
  panelPeriod: (period: string) => `panel:period:${period}`,
  panelRefresh: (period: string) => `panel:period:${period}:refresh`,
  panelQueue: (queue: "review" | "delivery" | "tickets" | "activations") => `panel:queue:${queue}`,
  panelExport: (period: string) => `panel:export:${period}`,
  panelOrderSelect: "panel:order",

  // Administração de produtos por botões.
  adminProduct: (productId: string) => `adm:prod:${productId}`,
  adminProductList: "adm:list",
  adminProductSelect: "adm:listsel",
  adminProductNew: "adm:new",
  adminProductNewSubmit: "adm:newsend",
  adminProductEdit: (productId: string) => `adm:edit:${productId}`,
  adminProductEditSubmit: (productId: string) => `adm:editsend:${productId}`,
  adminProductImage: (productId: string) => `adm:photo:${productId}`,
  adminProductImageSubmit: (productId: string) => `adm:photosend:${productId}`,
  adminProductToggle: (productId: string) => `adm:toggle:${productId}`,
  adminProductStock: (productId: string) => `adm:stock:${productId}`,
  adminProductStockSubmit: (productId: string) => `adm:stocksend:${productId}`,
  adminProductDescription: (productId: string) => `adm:desc:${productId}`,
  adminProductContent: (productId: string) => `adm:content:${productId}`,
  adminProductFile: (productId: string) => `adm:file:${productId}`,
  adminProductRole: (productId: string) => `adm:role:${productId}`,
  adminProductVariants: (productId: string) => `adm:variants:${productId}`,
  adminVariantsModal: (productId: string) => `adm:variantsend:${productId}`,
  adminRoleModal: (productId: string) => `adm:rolesend:${productId}`,
  adminProductFileSubmit: (productId: string) => `adm:filesend:${productId}`,
  adminProductAnnounce: (productId: string) => `adm:announce:${productId}`,
  adminProductAnnounceSubmit: (productId: string) => `adm:announcesend:${productId}`,
  adminProductRemove: (productId: string) => `adm:remove:${productId}`,
  adminProductRemoveConfirm: (productId: string) => `adm:removeyes:${productId}`,

  // Formulários antigos de administração (mantidos para compatibilidade).
  adminDescriptionModal: (productId: string) => `admin:desc:${productId}`,
  adminContentModal: (productId: string) => `admin:content:${productId}`,
  adminKeysModal: (productId: string) => `admin:keys:${productId}`,

  configMessagesModal: "config:messages",

  // Ativação dos planos da loja oficial do Kernyx (prazo de até 72 horas).
  activationOpen: (orderId: string) => `act:open:${orderId}`,
  activationStage: (orderId: string, stage: string) => `act:stage:${orderId}:${stage}`,
  activationNote: (orderId: string) => `act:note:${orderId}`,
  activationNoteSubmit: (orderId: string) => `act:notesend:${orderId}`,
  activationSelect: "act:select",
  /** Cliente: informar o servidor onde o bot vai ficar. */
  activationGuild: (orderId: string) => `act:guild:${orderId}`,
  activationGuildSubmit: (orderId: string) => `act:guildsend:${orderId}`,

  // Central do Kernyx: ficha das lojas dos clientes, alertas e suspensão.
  storeOpen: (tenantId: string) => `store:open:${tenantId}`,
  storeSelect: "store:select",
  storeList: "store:list",
  storeSuspend: (tenantId: string) => `store:suspend:${tenantId}`,
  storeSuspendSubmit: (tenantId: string) => `store:suspendsend:${tenantId}`,
  storeReinstate: (tenantId: string) => `store:reinstate:${tenantId}`,

  // Pagamentos da loja (/config pagamentos).
  paymentSettingsRefresh: "paycfg:refresh",
  /** Botão "Conectar" desativado (o site ainda não está no ar). */
  paymentSettingsUnavailable: "paycfg:soon",
  paymentSettingsTest: "paycfg:test",
  paymentSettingsPix: "paycfg:pix",
  paymentSettingsPixSubmit: "paycfg:pixsend",
  paymentSettingsMode: (mode: "pix_manual" | "mercado_pago") => `paycfg:mode:${mode}`,
  paymentSettingsDisconnect: "paycfg:disconnect",
  paymentSettingsDisconnectConfirm: "paycfg:disconnectyes",

  // Segurança: verificação com captcha.
  verifyStart: "verify:start",
  verifyAnswer: "verify:answer",
  verifyAnswerSubmit: "verify:answersend",
} as const;

/** Campos dos formulários (modals). */
export const FIELD = {
  productVariants: "productVariants",
  panelRoles: "panelRoles",
  panelTitle: "panelTitle",
  panelDescription: "panelDescription",
  productRole: "productRole",
  roleDays: "roleDays",
  quantity: "quantity",
  description: "description",
  content: "content",
  keys: "keys",
  activationNote: "activationNote",
  activationGuild: "activationGuild",
  suspensionReason: "suspensionReason",
  keysFile: "keysFile",
  storeTitle: "storeTitle",
  storeDescription: "storeDescription",
  storeFooter: "storeFooter",
  storeColor: "storeColor",
  storeImageUrl: "storeImageUrl",
  coupon: "coupon",
  payerName: "payerName",
  proof: "proof",
  ticketReason: "ticketReason",
  ticketDescription: "ticketDescription",
  search: "search",
  productName: "productName",
  productPrice: "productPrice",
  productImage: "productImage",
  productPhoto: "productPhoto",
  productCategory: "productCategory",
  productDelivery: "productDelivery",
  productStockMode: "productStockMode",
  stockCount: "stockCount",
  deliveryFile: "deliveryFile",
  blockReason: "blockReason",
  refundReason: "refundReason",
  refundRestock: "refundRestock",
  reviewComment: "reviewComment",
  announceChannel: "announceChannel",
  announceMention: "announceMention",
  captcha: "captcha",
  pixKeyType: "pixKeyType",
  pixKey: "pixKey",
  pixName: "pixName",
  pixCity: "pixCity",
} as const;

export function parseCustomId(customId: string): { key: string; args: string[] } {
  const [area = "", action = "", ...args] = customId.split(":");
  return { key: `${area}:${action}`, args };
}

/** "-" nos argumentos significa "nenhum". */
export function optionalArg(value: string | undefined): string | undefined {
  return value && value !== "-" ? value : undefined;
}
