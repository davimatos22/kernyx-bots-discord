// Todas as telas do bot montadas com o máximo de dados.
// Usado pelo teste de limites e pelo script que valida as telas na API do Discord.
import { AttachmentBuilder } from "discord.js";
import type { View } from "../../src/discord/types.js";
import { categoryListView, couponListView, productAdminView, productListView, settingsView } from "../../src/discord/ui/admin.ui.js";
import {
  cartItemView,
  cartView,
  checkoutConfirmView,
  clearCartConfirmView,
  couponResultView,
} from "../../src/discord/ui/cart.ui.js";
import {
  categoriesView,
  productPostView,
  productsView,
  productView,
  searchResultsView,
} from "../../src/discord/ui/catalog.ui.js";
import {
  cartChannelClosedLogView,
  cartChannelClosingView,
  cartChannelIntro,
  cartChannelRedirectView,
  notCartOwnerView,
} from "../../src/discord/ui/cart-channel.ui.js";
import {
  notOrderOwnerView,
  orderChannelClosedLogView,
  orderChannelClosingView,
  orderChannelFinishedView,
  orderChannelIntro,
  orderChannelRedirectView,
} from "../../src/discord/ui/order-channel.ui.js";
import { backupCreatedView, backupPreviewView, backupResultView, databaseBackupView, nukeAlertView } from "../../src/discord/ui/backup.ui.js";
import { messageView } from "../../src/discord/ui/common.js";
import { giveawayResultView, giveawayView } from "../../src/discord/ui/giveaway.ui.js";
import { rankingView } from "../../src/discord/ui/ranking.ui.js";
import { rolePanelView } from "../../src/discord/ui/role-panel.ui.js";
import { automodLogView, modDmView, modHistoryView } from "../../src/discord/ui/moderation.ui.js";
import { banLog, memberJoinedLog, memberLeftLog, memberUpdatedLog, messageDeletedLog, messageEditedLog } from "../../src/discord/ui/server-log.ui.js";
import { setupResultView } from "../../src/discord/ui/setup.ui.js";
import { text } from "../../src/discord/ui/v2.js";
import { customerProfileView } from "../../src/discord/ui/customer.ui.js";
import { cancelOrderConfirmView, orderPixDm, ordersListView, orderView, recoverOrderConfirmView } from "../../src/discord/ui/order.ui.js";
import { openTicketsView, PANEL_IMAGE, panelView, queueOrdersView, salesPanelImageInput } from "../../src/discord/ui/panel.ui.js";
import { renderSalesPanelPng } from "../../src/modules/branding/render.js";
import {
  deliveryView,
  lowStockAlertView,
  orderExpiredDm,
  orderRefundedDm,
  orderReminderDm,
  paymentConfirmedDm,
  abandonedCartDm,
  roleExpiredDm,
  roleReminderDm,
  stockBackDm,
  paymentDecisionView,
  paymentRejectConfirmView,
  paymentRejectedDm,
  paymentReviewView,
  paymentTimedOutDm,
  staffPaymentAlertView,
} from "../../src/discord/ui/payment.ui.js";
import { kernyxIntroView } from "../../src/discord/ui/kernyx-intro.ui.js";
import { publicReviewView, reviewRequestDm, reviewThanksView, staffReviewView } from "../../src/discord/ui/review.ui.js";
import {
  accountTooNewView,
  alreadyVerifiedView,
  captchaView,
  goodbyeView,
  raidAlertView,
  securityStatusView,
  setupProblemView,
  welcomeVerifiedView,
  welcomeView,
  verificationLockedView,
  verificationPausedView,
  verifiedView,
  verifyPanelView,
} from "../../src/discord/ui/security.ui.js";
import { storePanelView } from "../../src/discord/ui/store.ui.js";
import {
  ticketAlreadyOpenView,
  ticketClosedView,
  ticketCloseConfirmView,
  ticketCreatedView,
  ticketInactivityWarningView,
  ticketWelcomeView,
} from "../../src/discord/ui/ticket.ui.js";
import { settingsSchema } from "../../src/modules/settings/settings.definitions.js";
import {
  accountConnectedView,
  disconnectConfirmView,
  paymentSettingsView,
  pixKeyChangedView,
  pixPreviewCard,
} from "../../src/discord/ui/payment-settings.ui.js";
import { tenantsView } from "../../src/discord/ui/tenants.ui.js";
import { storeAlertView, storeReinstatedDm, storeReportView, storeSuspendedDm } from "../../src/discord/ui/stores.ui.js";
import { storeSignals, type StoreReport } from "../../src/modules/tenants/store-report.js";
import { helpView, introView, type HelpInput } from "../../src/discord/ui/help.ui.js";
import {
  activationAdminView,
  activationGuildSavedView,
  activationGuildStaffView,
  activationStaffAlertView,
  activationStartedDm,
  activationsQueueView,
  activationUpdatedDm,
  PLAN_DEADLINE_NOTICE,
} from "../../src/discord/ui/activation.ui.js";

export interface Sample {
  name: string;
  view: View;
  /** Mensagem privada: ganha a linha "Ir para a loja" (2 componentes). */
  dm?: boolean;
  /** Pode aparecer com um aviso no topo (2 componentes). */
  notice?: boolean;
}

const long = (n: number) => "x".repeat(n);
const now = new Date("2026-10-07T12:00:00Z");
const color = 0x5865f2;
const ID = "123456789012345678";
const IMAGE = "https://cdn.discordapp.com/embed/avatars/0.png";

const settings = {
  ...settingsSchema.parse({}),
  storeImageUrl: IMAGE,
  ticketCategoryId: ID,
  storeDescription: long(2000),
};
const category = { id: "c1", name: long(50), description: long(200), emoji: "🎮", position: 0, active: true, createdAt: now, updatedAt: now };
const product = (i: number, withImage = i % 2 === 0) => ({
  id: `p${i}`,
  name: `${long(70)}${i}`,
  description: long(2000),
  priceCents: 1999 * (i + 1),
  imageUrl: withImage ? IMAGE : null,
  categoryId: "c1",
  active: true,
  deliveryType: "KEY" as const,
  deliveryContent: null,
  deliveryRoleId: null,
  roleDays: null,
  promoPriceCents: null,
  promoEndsAt: null,
  variantOfId: null,
  stockMode: "ITEMS" as const,
  stockCount: 0,
  archivedAt: null,
  createdAt: now,
  updatedAt: now,
  category: { id: "c1", name: long(50), active: true },
});
const products = Array.from({ length: 8 }, (_, i) => product(i));
const availability = new Map(products.map((p, i) => [p.id, i]));
const ratings = new Map(products.map((p) => [p.id, { average: 4.5, count: 12 }]));

const cart = {
  lines: Array.from({ length: 10 }, (_, i) => ({
    productId: `p${i}`,
    name: long(80),
    quantity: 10,
    unitPriceCents: 999999,
    lineTotalCents: 9999990,
    available: 3,
    problem: "só restam 3",
  })),
  subtotalCents: 99999900,
  coupon: {
    code: "BLACKFRIDAY2026",
    exists: true,
    label: "100% de desconto",
    discountCents: 99999899,
    problem: "vale para compras a partir de R$ 100.000,00",
  },
  totalCents: 1,
  totalQuantity: 100,
  hasProblems: true,
};

let orderSeq = 0;
const order = (status: string) =>
  ({
    id: `o${++orderSeq}`,
    code: `PED-${String(orderSeq).padStart(8, "0")}`,
    userId: "u1",
    customerName: long(32),
    status,
    subtotalCents: 99999900,
    discountCents: 500,
    totalCents: 99999400,
    couponCode: "BLACKFRIDAY2026",
    paymentMethod: "PIX",
    expiresAt: now,
    reminderSentAt: null,
    paymentClaimedAt: now,
    payerName: long(100),
    reviewedBy: ID,
    staffAlertSentAt: null,
    refundedAt: now,
    refundReason: long(300),
    paidAt: now,
    deliveredAt: null,
    cancelledAt: null,
    cancelReason: long(200),
    deliveryInfo: null,
    createdAt: now,
    updatedAt: now,
    items: Array.from({ length: 10 }, (_, i) => ({
      id: `i${i}`,
      orderId: "o1",
      productId: `p${i}`,
      productName: long(80),
      unitPriceCents: 999999,
      quantity: 10,
      totalCents: 9999990,
      deliveryType: "KEY",
      deliverySnapshot: null,
      deliveryFileId: null,
      createdAt: now,
    })),
    user: { discordId: ID, username: long(32) },
  }) as never;

const pix = { code: long(250), imageName: "pix-ped-7k3f9q2m.png" };
export const bigDelivery = {
  lines: Array.from({ length: 10 }, (_, i) => ({
    productName: long(80),
    quantity: 10,
    contents: Array.from({ length: 10 }, () => long(500)),
    files: i < 3 ? [{ id: `f${i}`, name: `${long(60)}.pdf` }] : [],
  })),
  complete: true,
};
const deliveryFiles = Array.from({ length: 3 }, (_, i) => ({ id: `f${i}`, name: `${long(60)}.pdf`, data: Buffer.from("pdf") }));

const ticket = {
  id: "t1",
  number: 9999,
  userId: "u1",
  orderId: "o1",
  channelId: ID,
  reason: "payment",
  description: long(1000),
  status: "OPEN",
  claimedBy: ID,
  inactivityWarnedAt: null,
  inactivityWarningId: null,
  closedBy: "system",
  createdAt: now,
  closedAt: now,
  user: { discordId: ID, username: long(32) },
  order: { id: "o1", code: "PED-7K3F9Q2M", status: "PAID", totalCents: 999, payerName: long(100) },
} as never;

const review = {
  id: "r1",
  orderId: "o1",
  userId: "u1",
  rating: 5,
  comment: long(500),
  hidden: false,
  messageId: null,
  createdAt: now,
  user: { discordId: ID, username: long(32) },
  order: { code: "PED-7K3F9Q2M", items: Array.from({ length: 10 }, () => ({ productId: "p", productName: long(80), quantity: 3 })) },
} as never;

const stats = (days: number) =>
  ({
    period: days === 7 ? "7d" : "30d",
    since: now,
    revenueCents: 999999999,
    previousRevenueCents: 888888888,
    discountCents: 99999,
    paidOrders: 9999,
    couponOrders: 999,
    createdOrders: 99999,
    lostOrders: 999,
    averageTicketCents: 99999,
    conversion: 0.42,
    daily: Array.from({ length: days }, (_, i) => ({ label: `0${i % 9}/10`, revenueCents: i * 99999, orders: i })),
    topProducts: Array.from({ length: 5 }, () => ({ name: long(80), quantity: 999, revenueCents: 9999999 })),
    topCustomers: Array.from({ length: 3 }, () => ({ discordId: ID, username: long(32), orders: 99, revenueCents: 999999 })),
    lowStock: Array.from({ length: 5 }, (_, i) => ({ name: long(80), available: i })),
    queue: { pendingPayment: 99, waitingReview: 99, awaitingDelivery: 99, openTickets: 99 },
  }) as never;

const coupon = {
  id: "c",
  code: "BLACKFRIDAY2026",
  type: "PERCENT",
  value: 10,
  minOrderCents: 9999,
  maxUses: 999,
  usesCount: 99,
  perUserLimit: 1,
  expiresAt: now,
  active: true,
  createdBy: null,
  createdAt: now,
  updatedAt: now,
};

const profile = {
  discordId: ID,
  user: { blockedAt: now, blockedBy: ID, blockedReason: long(300) },
  totalSpentCents: 999999,
  paidOrders: 99,
  openOrders: 2,
  lostOrders: 9,
  refundedOrders: 1,
  firstOrderAt: now,
  lastOrderAt: now,
  recentOrders: Array.from({ length: 10 }, () => order("PAID")),
  openTickets: 1,
  totalTickets: 9,
  reviews: { count: 9, average: 4.4 },
} as never;

export function buildSampleViews(): Sample[] {
  const samples: Sample[] = [
    {
      name: "painel da loja",
      notice: true,
      view: storePanelView({
        settings,
        highlights: { bestSellers: [1, 2, 3].map((i) => ({ id: `${i}`, name: long(80), priceCents: 999, sold: 9 })), activeProducts: 9 },
        rating: { average: 4.8, count: 99 },
        bannerUrl: "attachment://banner.png",
      }),
    },
    {
      name: "categorias",
      notice: true,
      view: categoriesView({ categories: Array.from({ length: 8 }, (_, i) => ({ ...category, id: `c${i}`, productCount: 99 })), page: 1, totalPages: 3, color }),
    },
    { name: "produtos", notice: true, view: productsView({ category, products, availability, ratings, page: 1, totalPages: 3, color }) },
    { name: "busca", notice: true, view: searchResultsView({ query: long(100), products, availability, ratings, color }) },
    { name: "produto", notice: true, view: productView(product(1, true), 5, { average: 4.5, count: 3 }, color) },
    {
      name: "anúncio do produto",
      view: productPostView({ product: product(1, true), available: 5, rating: { average: 4.5, count: 3 }, color, onSale: true, mention: "everyone" }),
    },
    {
      name: "anúncio esgotado",
      view: productPostView({ product: product(2, false), available: 0, rating: undefined, color, onSale: true }),
    },
    {
      name: "anúncio indisponível",
      view: productPostView({ product: product(3, true), available: 9, rating: undefined, color, onSale: false, mention: "here" }),
    },
    { name: "carrinho", notice: true, view: cartView(cart, color) },
    { name: "item do carrinho", notice: true, view: cartItemView(cart.lines[0]!, color) },
    { name: "esvaziar carrinho", view: clearCartConfirmView() },
    { name: "checkout", notice: true, view: checkoutConfirmView(cart, 1440, color) },
    {
      name: "cupom aplicado",
      view: couponResultView({ ok: true, code: "BLACKFRIDAY2026", label: "100% de desconto", discountCents: 99999899, totalCents: 1 }),
    },
    { name: "cupom não aplicado", view: couponResultView({ ok: false, typed: long(40), message: long(300) }) },
    { name: "PIX na DM", dm: true, view: orderPixDm(order("PENDING"), pix) },
    { name: "meus pedidos", notice: true, view: ordersListView(Array.from({ length: 10 }, () => order("PENDING")), color) },
    { name: "cancelar pedido", view: cancelOrderConfirmView(order("PENDING")) },
    { name: "recuperar pedido", view: recoverOrderConfirmView(order("EXPIRED")) },
    { name: "conferência de pagamento", notice: true, view: paymentReviewView(order("WAITING_PAYMENT"), { proofName: "comprovante.png" }) },
    { name: "recusar pagamento", view: paymentRejectConfirmView(order("WAITING_PAYMENT")) },
    { name: "entrega enorme", notice: true, view: deliveryView(order("DELIVERED"), bigDelivery, color, { files: deliveryFiles }) },
    { name: "DM pagamento confirmado", dm: true, view: paymentConfirmedDm(order("DELIVERED"), bigDelivery, color, { files: deliveryFiles }) },
    { name: "DM pagamento recusado", dm: true, view: paymentRejectedDm(order("FAILED")) },
    { name: "DM pagamento recusado (com denúncia)", dm: true, view: paymentRejectedDm(order("FAILED"), "https://discord.gg/qVUznn8JqM") },
    { name: "DM pagamento não conferido", dm: true, view: paymentTimedOutDm("PED-7K3F9Q2M") },
    { name: "DM pagamento não conferido (com denúncia)", dm: true, view: paymentTimedOutDm("PED-7K3F9Q2M", "https://discord.gg/qVUznn8JqM") },
    { name: "DM reembolso", dm: true, view: orderRefundedDm(order("REFUNDED")) },
    { name: "DM lembrete", dm: true, view: orderReminderDm({ id: "o1", code: "PED-1", totalCents: 1, expiresAt: now }) },
    { name: "DM expirado", dm: true, view: orderExpiredDm("PED-1") },
    { name: "alerta para a equipe", view: staffPaymentAlertView(order("WAITING_PAYMENT"), 30) },
    { name: "estoque baixo", view: lowStockAlertView(Array.from({ length: 10 }, (_, i) => ({ name: long(80), available: i }))) },
    { name: "ticket: boas-vindas", notice: true, view: ticketWelcomeView(ticket, color) },
    { name: "ticket: denúncia de loja", notice: true, view: ticketWelcomeView({ ...ticket, reason: "report" } as never, color) },
    { name: "carrinho: ir pro canal (novo)", view: cartChannelRedirectView(ID, "https://discord.com/channels/1/2", true) },
    { name: "carrinho: ir pro canal", view: cartChannelRedirectView(ID, "https://discord.com/channels/1/2", false) },
    {
      name: "carrinho: primeira mensagem do canal",
      view: { components: [text(cartChannelIntro(ID)), ...checkoutConfirmView(cart, 180, color).components] },
    },
    { name: "carrinho: canal fecha sozinho", view: cartChannelClosingView(new Date(Date.now() + 3_600_000), true) },
    {
      name: "carrinho: canal fechado (equipe)",
      view: cartChannelClosedLogView({ discordId: ID, username: long(32), reason: "pedido entregue", openedAt: new Date(), messages: 99, transcriptName: "carrinho-cliente.txt" }),
    },
    { name: "carrinho: botão de outra pessoa", view: notCartOwnerView() },
    { name: "pedido: ir pro canal do pedido", view: orderChannelRedirectView("PED-7K3F9Q2M", ID, "https://discord.com/channels/1/2") },
    { name: "pedido: canal fecha depois da entrega", view: orderChannelClosingView(new Date(Date.now() + 3_600_000), true) },
    { name: "pedido: canal fecha (pedido cancelado)", view: orderChannelFinishedView("sem pagamento confirmado", new Date(Date.now() + 600_000)) },
    {
      name: "pedido: canal fechado (equipe)",
      view: orderChannelClosedLogView({ code: "PED-7K3F9Q2M", discordId: ID, username: long(32), reason: "fechado pelo cliente", openedAt: new Date(), messages: 99, transcriptName: "pedido-cliente-9q2m.txt" }),
    },
    { name: "pedido: canal de outra pessoa", view: notOrderOwnerView() },
    { name: "ticket: criado", view: ticketCreatedView(ticket, "https://discord.com/channels/1/2", "o1") },
    { name: "ticket: já aberto", view: ticketAlreadyOpenView(ID, "https://discord.com/channels/1/2") },
    { name: "ticket: fechar?", view: ticketCloseConfirmView(ticket) },
    { name: "ticket: inatividade", view: ticketInactivityWarningView(ticket, 48, 12) },
    { name: "ticket: fechado (equipe)", view: ticketClosedView(ticket, { messages: 99, forCustomer: false, transcriptName: "ticket-9999.txt", reason: "sem resposta" }) },
    { name: "ticket: fechado sem o cliente escrever (DM)", dm: true, view: ticketClosedView(ticket, { messages: 0, forCustomer: true, transcriptName: "ticket-0042.txt" }) },
    { name: "ticket: fechado (DM)", dm: true, view: ticketClosedView(ticket, { messages: 99, forCustomer: true, customerWrote: true, transcriptName: "ticket-9999.txt" }) },
    { name: "painel 7 dias", notice: true, view: panelView(stats(7), { average: 4.8, count: 99 }, color) },
    { name: "painel 30 dias", notice: true, view: panelView(stats(30), { average: 4.8, count: 99 }, color) },
    {
      name: "painel com imagem",
      notice: true,
      view: {
        ...panelView(stats(7), { average: 4.8, count: 99 }, color, { open: 9, late: 1 }, { image: PANEL_IMAGE }),
        files: [new AttachmentBuilder(renderSalesPanelPng(salesPanelImageInput(stats(7), "#5865F2")), { name: PANEL_IMAGE })],
      },
    },
    {
      name: "painel tudo em dia",
      notice: true,
      view: panelView(
        { ...(stats(7) as object), queue: { pendingPayment: 3, waitingReview: 0, awaitingDelivery: 0, openTickets: 0 } } as never,
        { average: null, count: 0 },
        color,
        { open: 0, late: 0 },
      ),
    },
    {
      name: "fila de pagamentos",
      notice: true,
      view: queueOrdersView("review", Array.from({ length: 25 }, () => ({ ...(order("WAITING_PAYMENT") as object), payerName: long(60) })) as never),
    },
    { name: "tickets abertos", notice: true, view: openTicketsView(Array.from({ length: 25 }, (_, i) => ({ ...(ticket as object), id: `t${i}`, channelId: `${ID.slice(0, -2)}${String(i).padStart(2, "0")}` })) as never, "1") },
    {
      name: "cartão do produto",
      notice: true,
      view: productAdminView(
        product(1, true) as never,
        { available: 999, reserved: 99, sold: 9999 },
        { id: "f", name: long(100), size: 999999, createdAt: now },
        Array.from({ length: 8 }, (_, i) => ({ channelId: `${ID.slice(0, -1)}${i}`, url: `https://discord.com/channels/1/2/${i}` })),
      ),
    },
    {
      name: "cartão do produto (cargo)",
      notice: true,
      view: productAdminView(
        { ...product(2, true), deliveryType: "ROLE", stockMode: "UNLIMITED", deliveryRoleId: ID, roleDays: 365 } as never,
        { available: null, reserved: 99, sold: 9999 },
        null,
        [],
        { names: Array.from({ length: 24 }, () => long(80)), mainName: null },
      ),
    },
    {
      name: "anúncio com variações e promoção",
      view: productPostView({
        product: { ...product(4, true), promoPriceCents: 999, promoEndsAt: new Date(Date.now() + 3_600_000) } as never,
        available: 5,
        rating: { average: 4.5, count: 3 },
        color,
        onSale: true,
        mention: "everyone",
        variants: Array.from({ length: 24 }, (_, i) => ({ product: { ...product(i), promoPriceCents: null, promoEndsAt: null } as never, available: i })),
      }),
    },
    {
      name: "produto com variações",
      notice: true,
      view: productView(
        { ...product(5, true), promoPriceCents: 999, promoEndsAt: new Date(Date.now() + 3_600_000) } as never,
        5,
        { average: 4.5, count: 3 },
        color,
        Array.from({ length: 24 }, (_, i) => ({ product: { ...product(i), promoPriceCents: null, promoEndsAt: null } as never, available: i })),
      ),
    },
    {
      name: "anúncio de cargo VIP",
      view: productPostView({
        product: { ...product(3, false), deliveryType: "ROLE", stockMode: "UNLIMITED", deliveryRoleId: ID, roleDays: 30 } as never,
        available: null,
        rating: { average: 4.5, count: 3 },
        color,
        onSale: true,
      }),
    },
    {
      name: "entrega com cargo",
      dm: true,
      view: paymentConfirmedDm(
        order("DELIVERED"),
        {
          lines: [
            ...bigDelivery.lines.slice(0, 6),
            { productName: long(80), quantity: 10, contents: [], files: [], role: { roleId: ID, expiresAt: now } },
          ],
          complete: true,
        },
        color,
      ),
    },
    { name: "voltou ao estoque", dm: true, view: stockBackDm({ productId: "p1", name: long(100), priceCents: 999999, available: 99 }) },
    {
      name: "carrinho esquecido",
      dm: true,
      view: abandonedCartDm({ items: Array.from({ length: 12 }, () => ({ name: long(100), quantity: 99 })), totalCents: 99999999 }),
    },
    {
      name: "ranking",
      view: rankingView({
        buyers: Array.from({ length: 10 }, (_, i) => ({ discordId: ID, username: long(32), orders: 999 - i, totalCents: 9999999 })),
        period: "mes",
        color,
        viewerId: ID,
      }),
    },
    {
      name: "sorteio aberto",
      view: giveawayView(
        { id: "g".repeat(25), channelId: ID, messageId: ID, prize: long(200), winnersCount: 20, customersOnly: true, endsAt: now, endedAt: null, winnerIds: [], createdBy: ID, createdAt: now },
        99999,
        color,
      ),
    },
    {
      name: "sorteio encerrado",
      view: giveawayView(
        { id: "g".repeat(25), channelId: ID, messageId: ID, prize: long(200), winnersCount: 20, customersOnly: false, endsAt: now, endedAt: now, winnerIds: Array.from({ length: 40 }, () => ID), createdBy: ID, createdAt: now },
        99999,
        color,
      ),
    },
    {
      name: "sorteio: resultado",
      view: giveawayResultView(
        { id: "g", channelId: ID, messageId: ID, prize: long(200), winnersCount: 20, customersOnly: false, endsAt: now, endedAt: now, winnerIds: [], createdBy: ID, createdAt: now },
        Array.from({ length: 20 }, () => ID),
      ),
    },
    { name: "cargo: lembrete de renovação", dm: true, view: roleReminderDm({ productName: long(100), productId: "p1", expiresAt: now }) },
    { name: "cargo: acabou", dm: true, view: roleExpiredDm({ productName: long(100), productId: "p1" }) },
    { name: "lista de produtos", notice: true, view: productListView(Array.from({ length: 50 }, (_, i) => product(i)) as never, new Map()) },
    { name: "categorias (admin)", notice: true, view: categoryListView(Array.from({ length: 50 }, () => ({ ...category, productCount: 9 }))) },
    { name: "cupons", notice: true, view: couponListView(Array.from({ length: 50 }, () => coupon) as never) },
    { name: "configurações", notice: true, view: settingsView(settings, [long(200), long(200), long(200)]) },
    { name: "ficha do cliente", notice: true, view: customerProfileView(profile, { username: long(32), avatarUrl: IMAGE }) },
    { name: "pedido de avaliação", dm: true, view: reviewRequestDm(order("DELIVERED")) },
    { name: "avaliação: obrigado", view: reviewThanksView(5, true) },
    { name: "avaliação pública", view: publicReviewView(review) },
    { name: "avaliação (equipe)", view: staffReviewView(review) },
    { name: "aviso longo", view: messageView("error", long(3000)) },
    { name: "verificação: painel", view: verifyPanelView({ color, minAccountDays: 7, locked: false, lockedUntil: null }) },
    { name: "verificação: painel trancado", view: verifyPanelView({ color, minAccountDays: 0, locked: true, lockedUntil: now }) },
    { name: "verificação: captcha", notice: true, view: captchaView("verificacao.png", { attemptsLeft: 2 }) },
    { name: "verificação: sucesso", view: verifiedView(ID) },
    { name: "verificação: já verificado", view: alreadyVerifiedView() },
    { name: "verificação: conta nova", view: accountTooNewView(1, 365) },
    { name: "verificação: muitas tentativas", view: verificationLockedView(now) },
    { name: "verificação: pausada", view: verificationPausedView() },
    { name: "verificação: alerta de ataque", view: raidAlertView(200, 10) },
    { name: "verificação: configuração (equipe)", view: setupProblemView(long(200), true) },
    { name: "verificação: configuração (membro)", view: setupProblemView(long(200), false) },
    {
      name: "segurança: status",
      notice: true,
      view: securityStatusView({
        color,
        verifyChannelId: ID,
        verifiedRoleId: ID,
        panelPublished: true,
        minAccountDays: 365,
        raidLimit: 200,
        lockedUntil: now,
        welcomeChannelId: ID,
        welcomeGeneralChannelId: ID,
        automod: `${long(200)}
-# ${long(400)}`,
        serverLogChannelId: ID,
        antinuke: long(300),
        checks: Array.from({ length: 7 }, (_, i) => ({ ok: i % 2 === 0, text: long(200) })),
        stats: { passed24h: 99999, passed7d: 99999, blocked7d: 9999, failed7d: 9999 },
      }),
    },
    {
      name: "boas-vindas",
      view: {
        ...welcomeView({ memberId: ID, imageName: "boas-vindas.png", verifyChannelId: ID, message: long(500), color }),
        files: [],
      },
    },
    { name: "boas-vindas: chegou (geral)", view: welcomeVerifiedView(ID, color) },
    { name: "boas-vindas: saiu", view: goodbyeView(long(32)) },
    {
      name: "moderação: histórico",
      view: modHistoryView({
        target: { id: ID, username: long(32), avatarUrl: IMAGE },
        actions: Array.from({ length: 20 }, (_, i) => ({
          id: `m${i}`,
          targetId: ID,
          targetName: long(32),
          moderatorId: i % 3 === 0 ? "system" : ID,
          type: (["WARN", "TIMEOUT", "KICK", "BAN", "AUTOMOD", "PURGE", "UNBAN", "UNTIMEOUT"] as const)[i % 8]!,
          reason: long(500),
          durationMinutes: i % 2 === 0 ? 1440 : null,
          createdAt: now,
        })),
        summary: { WARN: 99, TIMEOUT: 99, KICK: 9, BAN: 9, AUTOMOD: 999, PURGE: 9, UNBAN: 9, UNTIMEOUT: 9 },
        warnings30d: 3,
        warnLimit: 3,
      }),
    },
    { name: "registro: apagada", view: messageDeletedLog({ authorId: ID, channelId: ID, content: long(4000), attachments: [long(300)], sentAt: now }) },
    { name: "registro: editada", view: messageEditedLog({ authorId: ID, channelId: ID, url: "https://discord.com/channels/1/2/3", before: long(4000), after: long(4000) }) },
    { name: "registro: entrou", view: memberJoinedLog({ userId: ID, username: long(32), createdAt: now, memberCount: 99999 }) },
    { name: "registro: saiu", view: memberLeftLog({ userId: ID, username: long(32), joinedAt: now, roles: Array.from({ length: 60 }, () => ID) }) },
    { name: "registro: cargos", view: memberUpdatedLog({ userId: ID, added: Array.from({ length: 30 }, () => ID), removed: Array.from({ length: 30 }, () => ID), nickname: { before: long(32), after: long(32) } }) },
    { name: "registro: banido", view: banLog({ userId: ID, username: long(32), banned: true, reason: long(500) }) },
    {
      name: "#como-funciona do servidor do Kernyx",
      view: kernyxIntroView({ plansChannelId: ID, plansChannelUrl: "https://discord.com/channels/1/2" }),
    },
    {
      name: "nuke: alerta",
      view: nukeAlertView({ executorId: ID, count: 50, result: long(200), latestBackupId: "b1", latestBackupAt: now }),
    },
    {
      name: "nuke: alerta no privado do dono (link para o alerta no servidor)",
      view: nukeAlertView({ executorId: ID, count: 50, result: long(200), latestBackupId: "b1", latestBackupAt: now, dm: { staffAlertUrl: "https://discord.com/channels/1/2/3" } }),
      dm: true,
    },
    {
      name: "nuke: alerta no privado do dono (sem canal da equipe)",
      view: nukeAlertView({ executorId: ID, count: 50, result: long(200), latestBackupId: "b1", latestBackupAt: now, dm: { staffAlertUrl: null } }),
      dm: true,
    },
    {
      name: "backup: prévia",
      view: backupPreviewView({
        backupId: "b1",
        createdAt: now,
        roles: Array.from({ length: 80 }, (_, i) => ({ id: `${i}`, name: long(30), color: 0, hoist: false, mentionable: false, permissions: "0", position: i })),
        channels: Array.from({ length: 200 }, (_, i) => ({
          id: `${i}`, name: long(30), type: 0, parentId: null, position: i, topic: null, nsfw: false, rateLimitPerUser: 0, bitrate: null, userLimit: null, overwrites: [],
        })),
        totalRoles: 250,
        totalChannels: 500,
      }),
    },
    { name: "backup: restaurado", view: backupResultView({ roles: 80, channels: 200, memberRoles: 9999, failed: Array.from({ length: 50 }, () => long(30)) }) },
    { name: "backup: criado", view: backupCreatedView({ roles: 250, channels: 500, members: false }) },
    {
      name: "painel de cargos",
      view: rolePanelView({
        panelId: "p".repeat(25),
        title: long(100),
        description: long(1000),
        roles: Array.from({ length: 25 }, (_, i) => ({ id: `${ID.slice(0, -2)}${String(i).padStart(2, "0")}`, name: long(100) })) as never,
        color,
      }),
    },
    { name: "moderação: DM", dm: true, view: modDmView({ type: "TIMEOUT", guildName: long(100), reason: long(500), durationMinutes: 60 }) },
    {
      name: "moderação automática (equipe)",
      view: automodLogView({ userId: ID, username: long(32), channelId: ID, reason: long(200), excerpt: long(2000), timeoutMinutes: 10 }),
    },
    {
      name: "instalação (loja)",
      view: setupResultView({
        title: "🛒 Loja instalada",
        who: "kex",
        lines: Array.from({ length: 8 }, (_, i) => ({ created: i % 2 === 0, text: long(150) })),
        next: [long(120), long(120), long(120)],
      }),
    },
    {
      name: "instalação (segurança)",
      view: setupResultView({
        title: "🛡️ Segurança instalada",
        who: "nyx",
        lines: Array.from({ length: 7 }, (_, i) => ({ created: i % 2 === 1, text: long(200) })),
        next: [long(150), long(150), long(150)],
      }),
    },
  ];

  for (const status of ["PENDING", "WAITING_PAYMENT", "PAID", "DELIVERED", "CANCELLED", "EXPIRED", "REFUNDED", "FAILED"]) {
    for (const isOwner of [true, false]) {
      samples.push({
        name: `pedido ${status} (${isOwner ? "cliente" : "equipe"})`,
        notice: true,
        view: orderView(order(status), { isOwner, color, pix, supportEnabled: true, customerBlocked: true }),
      });
    }
  }
  // Primeira mensagem do canal do pedido: marca o cliente e mostra o pedido com o PIX.
  samples.push({
    name: "pedido: primeira mensagem do canal do pedido",
    notice: true,
    view: {
      components: [
        text(orderChannelIntro(ID, "PED-7K3F9Q2M")),
        ...orderView(order("PENDING"), { isOwner: true, color, pix, supportEnabled: true, customerBlocked: true }).components,
      ],
    },
  });
  // Pagamento automático (Mercado Pago): pedido com e sem o PIX já gerado.
  const automatic = (status: string, withPix: boolean) =>
    ({
      ...(order(status) as object),
      paymentMethod: "MERCADO_PAGO",
      paymentIntegrationId: "int1",
      providerOrderId: `ORD${long(30)}`,
      providerPaymentId: `PAY${long(30)}`,
      providerStatus: "action_required",
      pixCopyPaste: withPix ? long(250) : null,
      providerCheckedAt: now,
      providerError: long(300),
    }) as never;
  for (const isOwner of [true, false]) {
    for (const withPix of [true, false]) {
      samples.push({
        name: `pedido automático ${withPix ? "com" : "sem"} PIX (${isOwner ? "cliente" : "equipe"})`,
        notice: true,
        view: orderView(automatic("PENDING", withPix), { isOwner, color, pix: withPix ? pix : undefined, supportEnabled: true, customerBlocked: true }),
      });
    }
  }
  samples.push({ name: "PIX automático na DM", dm: true, view: orderPixDm(automatic("PENDING", true), pix) });
  samples.push({
    name: "decisão automática",
    view: paymentDecisionView(automatic("DELIVERED", true), { staffId: "mercadopago", customerNotified: false, delivery: bigDelivery, title: "💰 Pagamento confirmado pelo Mercado Pago" }),
  });

  const integration = {
    id: "int1",
    provider: "MERCADO_PAGO",
    status: "ERROR",
    accountId: "123456789",
    accountName: long(100),
    accountEmailHint: `${long(40)}***@${long(40)}.com`,
    accessTokenEnc: "v1:x",
    refreshTokenEnc: "v1:y",
    tokenExpiresAt: now,
    scope: null,
    liveMode: true,
    connectedBy: ID,
    connectedAt: now,
    lastCheckedAt: now,
    lastError: long(300),
    disconnectedAt: null,
    disconnectedBy: null,
    createdAt: now,
    updatedAt: now,
  } as never;
  for (const state of ["not_configured", "not_connected", "connected", "error", "expired", "revoked"] as const) {
    for (const mode of ["pix_manual", "mercado_pago"] as const) {
      samples.push({
        name: `pagamentos: ${state} (${mode})`,
        notice: true,
        view: paymentSettingsView({
          color,
          mode,
          state,
          integration: state === "not_configured" || state === "not_connected" ? null : integration,
          connectUrl: state === "not_configured" ? null : `https://kernyx.com.br/mp/conectar?t=${long(300)}`,
          pix: state === "error" ? null : { keyHint: "123e•••4000", name: long(25), city: long(15), fromFile: state === "expired" },
        }),
      });
    }
  }
  samples.push({ name: "pagamentos: desconectar?", view: disconnectConfirmView({ color, accountName: long(100), pendingOrders: 99 }) });
  {
    const screen = paymentSettingsView({
      color,
      mode: "pix_manual",
      state: "connected",
      integration,
      connectUrl: `https://kernyx.com.br/mp/conectar?t=${long(300)}`,
      pix: { keyHint: "123e•••4000", name: long(25), city: long(15), fromFile: false },
    });
    samples.push({
      name: "pagamentos: chave PIX salva (com QR de teste)",
      notice: true,
      view: { components: [...screen.components, pixPreviewCard(color, "pix-teste-da-chave.png")] },
    });
  }
  samples.push({ name: "pagamentos: chave PIX alterada (equipe)", view: pixKeyChangedView({ by: ID, keyHint: "123e•••4000", name: long(25), city: long(15) }) });
  samples.push({ name: "pagamentos: conta conectada (equipe)", view: accountConnectedView(integration) });
  samples.push({
    name: "central: clientes",
    notice: true,
    view: tenantsView({
      color,
      rolesConfigured: false,
      tenants: Array.from({ length: 12 }, (_, i) => ({
        tenant: {
          id: `loja-${i}-${"x".repeat(20)}`,
          name: long(60),
          ownerDiscordId: ID,
          modules: ["loja", "seguranca"],
          active: i % 3 !== 0,
          trialUntil: new Date(Date.now() + 86_400_000),
          databaseUrl: "postgresql://x",
        },
        license: { tenantId: `loja-${i}`, kex: i % 2 === 0 ? now : null, nyx: undefined },
        payments: { mode: i % 2 === 0 ? ("mercado_pago" as const) : ("pix_manual" as const), state: "error" as const, accountName: long(100) },
      })),
    }),
  });

  // Ativação dos planos da loja oficial (prazo de até 72 horas).
  const activation = (status: string, hoursLeft: number, guild: "none" | "informed" | "previous" = "informed") =>
    ({
      id: `a${status}`,
      orderId: "o1",
      status,
      guildId: guild === "none" ? null : "99999999999999999999",
      guildInformedAt: guild === "informed" ? now : null,
      startsAt: new Date(now.getTime() - (72 - hoursLeft) * 3_600_000),
      dueAt: new Date(now.getTime() + hoursLeft * 3_600_000),
      note: long(300),
      handledBy: ID,
      startedAt: now,
      readyAt: now,
      activatedAt: status === "ACTIVATED" ? now : null,
      cancelledAt: status === "CANCELLED" ? now : null,
      alertsSent: [],
      createdAt: now,
      updatedAt: now,
    }) as never;
  const withOrder = (status: string, hoursLeft: number, guild: "none" | "informed" | "previous" = "informed") =>
    ({
      ...(activation(status, hoursLeft, guild) as object),
      orderId: `o-${status}-${hoursLeft}`,
      order: {
        id: "o1",
        code: "PED-7K3F9Q2M",
        totalCents: 3990,
        paidAt: now,
        user: { discordId: ID, username: long(32) },
        items: Array.from({ length: 3 }, () => ({ productName: long(80), quantity: 1 })),
      },
    }) as never;
  const history = Array.from({ length: 15 }, () => ({ at: now, actorId: ID, summary: long(300) }));
  const tickets = Array.from({ length: 5 }, (_, i) => ({ number: 9990 + i, channelId: ID, status: "OPEN" }));
  samples.push(
    { name: "produto: plano com prazo de entrega", notice: true, view: productView(product(1, true), 5, { average: 4.5, count: 3 }, color, [], PLAN_DEADLINE_NOTICE) },
    {
      name: "anúncio: plano com prazo de entrega",
      view: productPostView({ product: product(1, true), available: 5, rating: undefined, color, onSale: true, deadlineNotice: PLAN_DEADLINE_NOTICE }),
    },
    { name: "checkout: plano com prazo de entrega", notice: true, view: checkoutConfirmView(cart, 1440, color, PLAN_DEADLINE_NOTICE) },
    {
      name: "pedido de plano aguardando PIX (cliente)",
      notice: true,
      view: orderView(order("PENDING"), { isOwner: true, color, pix, supportEnabled: true, deadlineNotice: PLAN_DEADLINE_NOTICE }),
    },
    { name: "DM do PIX de plano", dm: true, view: orderPixDm(order("PENDING"), pix, PLAN_DEADLINE_NOTICE) },
    {
      name: "meus pedidos com plano em ativação",
      notice: true,
      view: ordersListView(Array.from({ length: 10 }, () => order("DELIVERED")), color, new Map([["o1", activation("READY", -5)]])),
    },
    { name: "ativação: DM de início", dm: true, view: activationStartedDm({ id: "o1", code: "PED-7K3F9Q2M" }, activation("WAITING", 72, "none")) },
    {
      name: "ativação: DM de início (renovação, servidor anterior)",
      dm: true,
      view: activationStartedDm({ id: "o1", code: "PED-7K3F9Q2M" }, activation("WAITING", 72, "previous")),
    },
    { name: "ativação: servidor recebido (cliente)", dm: true, view: activationGuildSavedView({ id: "o1", code: "PED-7K3F9Q2M" }, activation("WAITING", 70)) },
    { name: "ativação: servidor informado (equipe)", view: activationGuildStaffView(withOrder("WAITING", 70), null) },
    { name: "ativação: servidor trocado (equipe)", view: activationGuildStaffView(withOrder("IN_PROGRESS", -2), "11111111111111111111") },
    {
      name: "fila de ativações sem servidor",
      view: activationsQueueView(Array.from({ length: 25 }, (_, i) => withOrder("WAITING", 70 - i * 4, "none"))),
    },
    {
      name: "pedido de plano sem servidor (cliente)",
      notice: true,
      view: orderView(order("DELIVERED"), { isOwner: true, color, supportEnabled: true, activation: activation("WAITING", 50, "none") }),
    },
    {
      name: "ativação sem servidor (equipe)",
      notice: true,
      view: activationAdminView(withOrder("WAITING", 50, "none"), { history, tickets, guildId: ID }),
    },
    { name: "fila de ativações", notice: true, view: activationsQueueView(Array.from({ length: 25 }, (_, i) => withOrder("WAITING", 70 - i * 4))) },
    { name: "fila de ativações vazia", view: activationsQueueView([]) },
    { name: "painel com ativações", notice: true, view: panelView(stats(7), { average: 4.8, count: 99 }, color, { open: 99, late: 9 }) },
  );
  for (const status of ["WAITING", "IN_PROGRESS", "READY", "ACTIVATED", "CANCELLED"]) {
    for (const hoursLeft of [30, -5]) {
      for (const isOwner of [true, false]) {
        samples.push({
          name: `pedido de plano ${status} ${hoursLeft > 0 ? "no prazo" : "atrasado"} (${isOwner ? "cliente" : "equipe"})`,
          notice: true,
          view: orderView(order("DELIVERED"), { isOwner, color, supportEnabled: true, activation: activation(status, hoursLeft) }),
        });
      }
      samples.push({
        name: `ativação ${status} ${hoursLeft > 0 ? "no prazo" : "atrasada"} (equipe)`,
        notice: true,
        view: activationAdminView(withOrder(status, hoursLeft), { history, tickets, guildId: ID }),
      });
    }
    const dm = activationUpdatedDm({ id: "o1", code: "PED-7K3F9Q2M" }, activation(status, 10));
    if (dm) samples.push({ name: `ativação: DM ${status}`, dm: true, view: dm });
  }
  for (const kind of ["inicio", "24h", "12h", "3h", "atraso"] as const) {
    samples.push({ name: `ativação: alerta ${kind}`, view: activationStaffAlertView(kind, withOrder("IN_PROGRESS", kind === "atraso" ? -1 : 2)) });
  }

  const steps = (done: boolean) =>
    Array.from({ length: 5 }, (_, i) => ({ done: done && i % 2 === 0, label: long(40), how: `\`${long(30)}\` → **${long(20)}**` }));
  const help = (staff: boolean, store: boolean, security: boolean): HelpInput => ({
    store: store ? { steps: steps(true) } : null,
    security: security ? { steps: steps(false), verifyChannelId: ID } : null,
    staff,
    supportUrl: "https://discord.gg/qVUznn8JqM",
    color,
  });
  samples.push(
    { name: "ajuda: Kex (cliente)", view: helpView(help(false, true, false)) },
    { name: "ajuda: Kex (equipe)", view: helpView(help(true, true, false)) },
    { name: "ajuda: Nyx (cliente)", view: helpView(help(false, false, true)) },
    { name: "ajuda: Nyx (equipe)", view: helpView(help(true, false, true)) },
    { name: "ajuda: um bot só (equipe)", view: helpView(help(true, true, true)) },
    { name: "chegada: Kex (DM ao dono)", dm: true, view: introView(long(100), help(false, true, false)) },
    { name: "chegada: Nyx (DM ao dono)", dm: true, view: introView(long(100), help(false, false, true)) },
    { name: "chegada: um bot só (DM ao dono)", dm: true, view: introView(long(100), { ...help(false, true, true), supportUrl: null }) },
    { name: "ajuda: Kex (cliente, com denúncia)", view: helpView({ ...help(false, true, true), reportUrl: "https://discord.gg/qVUznn8JqM" }) },
  );
  for (const status of ["WAITING_PAYMENT", "PAID", "FAILED"]) {
    samples.push({
      name: `pedido ${status} (cliente, com denúncia)`,
      notice: true,
      view: orderView(order(status), {
        isOwner: true,
        color,
        supportEnabled: true,
        reportUrl: "https://discord.gg/qVUznn8JqM",
        now: new Date(Date.now() + 3 * 86_400_000),
      }),
    });
  }

  // Central do Kernyx: ficha das lojas dos clientes, alertas e suspensão.
  const storeTenant = {
    id: `loja-${"x".repeat(25)}`,
    name: long(100),
    ownerDiscordId: ID,
    modules: ["loja", "seguranca"],
    active: true,
    trialUntil: null,
    databaseUrl: "postgresql://x",
  };
  const storeReport: StoreReport = {
    generatedAt: now,
    products: Array.from({ length: 50 }, (_, i) => ({
      id: `p${i}`,
      name: long(100),
      priceCents: 999_999_99,
      flagged: i % 2 === 0 ? ["nitro", "contas", "conta full", "full acesso", "login e senha", "gift card"] : [],
    })),
    activeProducts: 200,
    sales30d: { count: 99_999, totalCents: 999_999_999_99 },
    undelivered: 999,
    unconfirmedClaims7d: 999,
    refunds7d: 999,
    pixKeyChanges7d: 999,
    lowReviews30d: 999,
    rating: { average: 1.25, count: 9999 },
    openTickets: 999,
    lastOrderAt: now,
  };
  const storeLicense = { tenantId: storeTenant.id, kex: now, nyx: null };
  const storeSuspension = { reason: long(300), at: now, by: ID };
  samples.push(
    {
      name: "central: ficha da loja com sinais",
      notice: true,
      view: storeReportView({ tenant: storeTenant, report: storeReport, signals: storeSignals(storeReport), suspension: null, license: storeLicense, color }),
    },
    {
      name: "central: ficha da loja suspensa",
      notice: true,
      view: storeReportView({
        tenant: storeTenant,
        report: storeReport,
        signals: storeSignals(storeReport),
        suspension: storeSuspension,
        license: storeLicense,
        color,
      }),
    },
    {
      name: "central: ficha sem acesso ao banco",
      notice: true,
      view: storeReportView({ tenant: { ...storeTenant, active: false }, report: null, signals: [], suspension: null, license: storeLicense, color }),
    },
    {
      name: "central: ficha de cliente só com a Nyx",
      view: storeReportView({ tenant: { ...storeTenant, modules: ["seguranca"] }, report: null, signals: [], suspension: null, license: storeLicense, color }),
    },
    { name: "central: alerta de sinais", view: storeAlertView(storeTenant, storeSignals(storeReport)) },
    { name: "central: loja suspensa (DM ao dono)", dm: true, view: storeSuspendedDm(long(100), long(300)) },
    { name: "central: loja reativada (DM ao dono)", dm: true, view: storeReinstatedDm(long(100)) },
    {
      name: "central: clientes com suspensas (25+)",
      notice: true,
      view: tenantsView({
        color,
        rolesConfigured: true,
        suspensions: new Map([[`loja-0-${"x".repeat(20)}`, storeSuspension]]),
        tenants: Array.from({ length: 30 }, (_, i) => ({
          tenant: { ...storeTenant, id: `loja-${i}-${"x".repeat(20)}`, name: long(100) },
          license: storeLicense,
        })),
      }),
    },
  );

  for (const offsite of ["sent", "skipped", "too_big", "failed"] as const) {
    samples.push({
      name: `backup do banco na hora (${offsite})`,
      notice: true,
      view: databaseBackupView({
        result: { size: 9_999_999, removed: 3, offsite },
        backups: Array.from({ length: 14 }, (_, i) => ({ createdAt: now, size: 99_999_999 - i })),
        keep: 14,
      }),
    });
  }
  for (const status of ["PAID", "DELIVERED", "FAILED", "REFUNDED"]) {
    samples.push({
      name: `decisão ${status}`,
      notice: true,
      view: paymentDecisionView(order(status), { staffId: ID, customerNotified: false, delivery: { ...bigDelivery, complete: false } }),
    });
  }
  return samples;
}

/** Pedido de exemplo (com todos os campos), para testes de tela. */
export { order as sampleOrder };
