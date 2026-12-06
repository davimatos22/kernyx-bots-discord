import { kernyxReportUrl } from "../kernyx-link.js";
import { prisma } from "../../database/client.js";
import { NotFoundError } from "../../lib/errors.js";
import { getActivationForOrder, planProductIds } from "../../modules/activations/activation.service.js";
import { getOrderById, listOrdersForCustomer, type OrderWithItems } from "../../modules/orders/order.service.js";
import { getOrderDelivery, pixCodeForOrder } from "../../modules/orders/payment.service.js";
import { loadProductFiles } from "../../modules/products/product.service.js";
import { getSettings } from "../../modules/settings/settings.service.js";
import type { View } from "../types.js";
import { PLAN_DEADLINE_NOTICE } from "../ui/activation.ui.js";
import { withNotice, type Notice } from "../ui/common.js";
import { orderPixDm, ordersListView, orderView, type PixInfo } from "../ui/order.ui.js";
import { deliveryView, pixQrAttachment } from "../ui/payment.ui.js";
import { hexToColor } from "../ui/theme.js";

interface Viewer {
  discordId: string;
  isStaff: boolean;
}

/** Gera o QR code do pedido (imagem anexada + texto do copia e cola). null se o PIX ainda não existe. */
async function pixFor(order: OrderWithItems) {
  const code = pixCodeForOrder(order);
  if (!code) return null;
  const image = await pixQrAttachment(code, order.code);
  const pix: PixInfo = { code, imageName: image.name ?? "pix.png" };
  return { pix, image };
}

/** Aviso do prazo de entrega quando o pedido tem um plano da loja oficial (null nas outras lojas). */
async function deadlineNoticeFor(order: OrderWithItems): Promise<string | null> {
  const plans = await planProductIds(order.items.map((i) => i.productId));
  return plans.size > 0 ? PLAN_DEADLINE_NOTICE : null;
}

export async function orderViewFor(order: OrderWithItems, viewer: Viewer, notice?: Notice): Promise<View> {
  const [settings, activation] = await Promise.all([getSettings(), getActivationForOrder(order.id)]);
  const isOwner = order.user.discordId === viewer.discordId;
  const deadlineNotice = order.status === "PENDING" || order.status === "WAITING_PAYMENT" ? await deadlineNoticeFor(order) : null;

  // O QR code só aparece para o dono, enquanto o pedido aguarda pagamento.
  const qr = isOwner && order.status === "PENDING" ? await pixFor(order) : null;
  const customerBlocked = !isOwner
    ? Boolean((await prisma.user.findUnique({ where: { discordId: order.user.discordId }, select: { blockedAt: true } }))?.blockedAt)
    : false;

  const view = orderView(order, {
    isOwner,
    color: hexToColor(settings.storeColor),
    pix: qr?.pix,
    supportEnabled: settings.ticketCategoryId !== null,
    customerBlocked,
    activation,
    deadlineNotice,
    reportUrl: kernyxReportUrl(),
  });
  return withNotice(qr ? { ...view, files: [qr.image] } : view, notice);
}

/** Mensagem privada com o PIX, enviada assim que o pedido é criado (null se o PIX ainda não existe). */
export async function orderPixDmView(order: OrderWithItems): Promise<View | null> {
  const qr = await pixFor(order);
  return qr ? { ...orderPixDm(order, qr.pix, await deadlineNoticeFor(order)), files: [qr.image] } : null;
}

/** Abre um pedido pelo ID interno, conferindo se o usuário pode vê-lo. */
export async function orderScreen(orderId: string, viewer: Viewer, notice?: Notice): Promise<View> {
  const order = await getOrderById(orderId);
  if (order.user.discordId !== viewer.discordId && !viewer.isStaff) {
    throw new NotFoundError("Pedido não encontrado.");
  }
  return orderViewFor(order, viewer, notice);
}

/** Carrega o conteúdo dos arquivos de uma entrega. */
export async function deliveryFiles(delivery: Awaited<ReturnType<typeof getOrderDelivery>>) {
  return loadProductFiles(delivery.lines.flatMap((l) => l.files.map((f) => f.id)));
}

/** Mostra ao dono o que foi entregue (chaves, links, textos e arquivos). */
export async function deliveryScreen(orderId: string, viewerDiscordId: string): Promise<View> {
  const order = await getOrderById(orderId);
  if (order.user.discordId !== viewerDiscordId) throw new NotFoundError("Pedido não encontrado.");
  if (order.status !== "PAID" && order.status !== "DELIVERED") {
    return orderViewFor(order, { discordId: viewerDiscordId, isStaff: false }, {
      kind: "warning",
      text: "A entrega fica disponível depois que o pagamento for confirmado.",
    });
  }
  const [delivery, settings] = await Promise.all([getOrderDelivery(orderId), getSettings()]);
  return deliveryView(order, delivery, hexToColor(settings.storeColor), { files: await deliveryFiles(delivery) });
}

export async function ordersScreen(discordId: string, notice?: Notice): Promise<View> {
  const [orders, settings] = await Promise.all([listOrdersForCustomer(discordId), getSettings()]);
  const activations = await prisma.planActivation.findMany({ where: { orderId: { in: orders.map((o) => o.id) } } });
  return withNotice(ordersListView(orders, hexToColor(settings.storeColor), new Map(activations.map((a) => [a.orderId, a]))), notice);
}
