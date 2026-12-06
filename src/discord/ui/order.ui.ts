import { ButtonStyle, StringSelectMenuBuilder } from "discord.js";
import type { Order, OrderStatus, PlanActivation } from "../../generated/prisma/client.js";
import { activationLabel, isActivationOpen } from "../../modules/activations/activation.service.js";
import { ORDER_STATUS_LABELS } from "../../modules/orders/order-status.js";
import { canCustomerCancel, isOrderOpen, type OrderWithItems } from "../../modules/orders/order.service.js";
import { isAutomaticPayment, RECOVERABLE_STATUSES } from "../../modules/orders/payment.service.js";
import { formatBRL } from "../../utils/money.js";
import { discordTime, truncate } from "../../utils/text.js";
import { CID } from "../custom-ids.js";
import type { View } from "../types.js";
import { activationBlock, guildButton } from "./activation.ui.js";
import { reportLine } from "./common.js";
import { type Mood, withCharacter } from "./characters.js";
import { Colors, orderStatusColor } from "./theme.js";
import { button, card, divider, facts, gallery, row, text, type Block } from "./v2.js";

/** Dados do PIX mostrados ao dono de um pedido aguardando pagamento. */
export interface PixInfo {
  /** Texto do "copia e cola". */
  code: string;
  /** Nome do arquivo da imagem do QR code anexada à mensagem. */
  imageName: string;
}

const STEPS = ["Pedido", "Pagamento", "Conferência", "Entrega"] as const;
const STEPS_DONE: Partial<Record<OrderStatus, number>> = { PENDING: 1, WAITING_PAYMENT: 2, PAID: 3, DELIVERED: 4 };
/** No pagamento automático não há conferência da equipe: o Mercado Pago confirma. */
const AUTO_STEPS = ["Pedido", "Pagamento", "Entrega"] as const;
const AUTO_STEPS_DONE: Partial<Record<OrderStatus, number>> = { PENDING: 1, PAID: 2, DELIVERED: 3 };

/** "✅ Pedido › ⏳ Pagamento › ▫️ Conferência › ▫️ Entrega" (null para pedidos encerrados). */
function orderProgress(status: OrderStatus, automatic = false): string | null {
  const done = (automatic ? AUTO_STEPS_DONE : STEPS_DONE)[status];
  if (done === undefined) return null;
  return (automatic ? AUTO_STEPS : STEPS).map((step, i) => `${i < done ? "✅" : i === done ? "⏳" : "▫️"} ${step}`).join("  ›  ");
}

/** A expressão do Kex em cada situação do pedido. */
const ORDER_MOODS: Record<OrderStatus, Mood> = {
  PENDING: "piscando",
  WAITING_PAYMENT: "pensando",
  PAID: "joinha",
  DELIVERED: "comemorando",
  CANCELLED: "dormindo",
  EXPIRED: "dormindo",
  FAILED: "surpreso",
  REFUNDED: "pensando",
};

function itemsAndTotal(order: OrderWithItems): string {
  const items = order.items.map((i) => `**${i.quantity}x ${i.productName}** — ${formatBRL(i.totalCents)}`).join("\n");
  const totals =
    order.discountCents > 0
      ? `Subtotal: ${formatBRL(order.subtotalCents)}\n🎟️ Cupom \`${order.couponCode}\`: -${formatBRL(order.discountCents)}\n### Total: ${formatBRL(order.totalCents)}`
      : `### Total: ${formatBRL(order.totalCents)}`;
  return truncate(`${items}\n\n${totals}`, 2500);
}

/** Bloco do PIX: passos, QR code e copia e cola. */
function pixBlocks(order: Pick<Order, "totalCents" | "paymentMethod">, pix: PixInfo): Block[] {
  return [
    text(
      "### 💠 Pagamento via PIX\n" +
        `**1.** No app do banco, vai em **PIX → Ler QR code**.\n` +
        `**2.** Confere se o valor é **${formatBRL(order.totalCents)}** e paga.\n` +
        (isAutomaticPayment(order)
          ? "**3.** Pronto! Assim que o PIX cair, o Kex confirma sozinho e entrega (leva poucos segundos)."
          : "**3.** Volta aqui e clica em **Já paguei** (se quiser, manda o comprovante)."),
    ),
    gallery({ url: `attachment://${pix.imageName}`, description: "QR code PIX" }),
    text(`**PIX copia e cola**\n\`\`\`${pix.code}\`\`\``),
  ];
}

/**
 * O link de denúncia só aparece quando o problema persiste: "Já paguei" ou pedido pago sem entrega há
 * mais de 24 horas, ou pagamento recusado. Numa loja que confirma em minutos, o comprador nem vê.
 */
function needsReportLink(order: OrderWithItems, now = new Date()): boolean {
  const DAY_MS = 86_400_000;
  const olderThanADay = (date: Date | null) => date !== null && now.getTime() - date.getTime() > DAY_MS;
  if (order.status === "FAILED") return order.paymentClaimedAt !== null;
  if (order.status === "WAITING_PAYMENT") return olderThanADay(order.paymentClaimedAt);
  if (order.status === "PAID") return olderThanADay(order.paidAt);
  return false;
}

export function orderView(
  order: OrderWithItems,
  options: {
    isOwner: boolean;
    color: number;
    pix?: PixInfo | undefined;
    supportEnabled: boolean;
    customerBlocked?: boolean;
    /** Plano da loja oficial do Kernyx: a ativação (prazo de até 72 horas), se já existe. */
    activation?: PlanActivation | null;
    /** Aviso antes do pagamento (ex.: prazo de entrega dos planos da loja oficial). */
    deadlineNotice?: string | null;
    /** Link para denunciar a loja ao Kernyx (só nos bots dos clientes do Kernyx). */
    reportUrl?: string | null;
    now?: Date;
  },
): View {
  const automatic = isAutomaticPayment(order);
  // Plano pago com ativação em andamento: o cargo já foi entregue, mas a entrega do bot ainda não.
  const activating = Boolean(options.activation && isActivationOpen(options.activation));
  const progress = orderProgress(activating && order.status === "DELIVERED" ? "PAID" : order.status, automatic);
  const header = `## 🧾 Pedido ${order.code}\n${progress ?? `**${ORDER_STATUS_LABELS[order.status]}**`}`;
  const statusLabel =
    activating && options.activation ? `💰 Pago · ${activationLabel(options.activation)}` : ORDER_STATUS_LABELS[order.status];
  const statusBlocks: (Block | false)[] = [];
  if (options.deadlineNotice && (order.status === "PENDING" || order.status === "WAITING_PAYMENT")) {
    statusBlocks.push(text(options.deadlineNotice));
  }

  if (order.status === "PENDING" && options.pix) statusBlocks.push(divider(), ...pixBlocks(order, options.pix));
  if (order.status === "PENDING" && automatic && !order.pixCopyPaste) {
    statusBlocks.push(
      divider(),
      text(
        options.isOwner
          ? "### ⏳ Gerando o PIX\nO Mercado Pago ainda não devolveu o PIX deste pedido. Clica em **Verificar pagamento** pra tentar de novo."
          : "### ⏳ PIX ainda não gerado\nO Mercado Pago não respondeu ao gerar a cobrança. O bot tenta de novo sozinho a cada minuto.",
      ),
    );
  }
  if (order.status === "WAITING_PAYMENT") {
    statusBlocks.push(
      text(
        options.isOwner
          ? "### 🔎 Conferindo seu pagamento\nRecebemos seu aviso! A equipe tá conferindo o PIX e você recebe uma mensagem assim que for confirmado."
          : "### 🔎 Pagamento em análise\nO cliente informou que já pagou. Confira no app do banco e confirme ou recuse.",
      ),
    );
  }
  if (options.activation) {
    statusBlocks.push(divider(), text(activationBlock(options.activation, options.isOwner ? "owner" : "staff")));
  }
  if (order.status === "PAID" && !options.activation) {
    statusBlocks.push(
      text(
        options.isOwner
          ? "### 📦 Entrega\nPagamento confirmado! A equipe vai te entregar em breve."
          : "### 📦 Entrega pendente\nEntregue os itens ao cliente e clique em **Marcar como entregue**.",
      ),
    );
  }
  if (order.status === "REFUNDED") {
    statusBlocks.push(
      text(
        `### ↩️ Reembolsado${order.refundedAt ? ` ${discordTime(order.refundedAt, "R")}` : ""}` +
          (order.refundReason ? `\nMotivo: ${truncate(order.refundReason, 200)}` : ""),
      ),
    );
  }
  if (order.cancelReason && !isOrderOpen(order) && order.status !== "REFUNDED") {
    statusBlocks.push(
      text(
        `**Motivo:** ${truncate(order.cancelReason, 200)}` +
          (options.isOwner && options.supportEnabled && (order.status === "EXPIRED" || order.status === "FAILED")
            ? "\nPagou e o pedido foi encerrado? Clica em **Preciso de ajuda** e manda o comprovante."
            : ""),
      ),
    );
  }
  if (options.isOwner && options.reportUrl && needsReportLink(order, options.now)) {
    statusBlocks.push(text(reportLine(options.reportUrl)));
  }
  if (!options.isOwner) {
    const staffInfo = [
      automatic
        ? `**Pagamento:** Mercado Pago (automático)${order.providerOrderId ? ` · cobrança \`${order.providerOrderId}\`` : ""}${
            order.providerStatus ? ` · ${order.providerStatus}` : ""
          }`
        : "**Pagamento:** PIX manual (chave da loja)",
      order.providerError ? `**Último problema:** ${truncate(order.providerError, 200)}` : null,
      order.payerName ? `**Pagador informado:** ${truncate(order.payerName, 100)}` : null,
      order.paymentClaimedAt ? `**Avisou o pagamento:** ${discordTime(order.paymentClaimedAt, "R")}` : null,
      order.reviewedBy ? `**Conferido por:** <@${order.reviewedBy}>` : null,
      options.customerBlocked ? "🚫 **Cliente bloqueado**" : null,
      `-# Cliente: ${order.user.username} (${order.user.discordId})`,
    ].filter(Boolean);
    statusBlocks.push(divider(), text(`### 🛡️ Equipe\n${staffInfo.join("\n")}`));
  }

  const actions = [];
  if (options.isOwner && order.status === "PENDING") {
    actions.push(
      automatic
        ? button(CID.orderCheck(order.id), "Verificar pagamento", ButtonStyle.Success, "🔄")
        : button(CID.orderPaid(order.id), "Já paguei", ButtonStyle.Success, "✅"),
    );
    if (options.pix) actions.push(button(CID.orderPixCode(order.id), "Copia e cola", ButtonStyle.Primary, "📄"));
  }
  if (options.isOwner && canCustomerCancel(order)) {
    actions.push(button(CID.orderCancel(order.id), "Cancelar pedido", ButtonStyle.Danger, "❌"));
  }
  if (options.isOwner && (order.status === "PAID" || order.status === "DELIVERED")) {
    actions.push(button(CID.orderDelivery(order.id), "Ver entrega", ButtonStyle.Success, "📦"));
  }
  if (options.isOwner && options.activation && isActivationOpen(options.activation)) {
    actions.push(guildButton(order.id, options.activation));
  }
  if (!options.isOwner) {
    if (order.status === "PENDING" && automatic) {
      actions.push(button(CID.orderCheck(order.id), "Conferir no Mercado Pago", ButtonStyle.Primary, "🔄"));
    }
    if (order.status === "WAITING_PAYMENT") {
      actions.push(button(CID.paymentApprove(order.id), "Confirmar pagamento", ButtonStyle.Success, "✅"));
      actions.push(button(CID.paymentReject(order.id), "Recusar", ButtonStyle.Danger, "✖️"));
    }
    if (order.status === "PAID") {
      actions.push(button(CID.paymentDelivered(order.id), "Marcar como entregue", ButtonStyle.Success, "📦"));
    }
    if (order.status === "PAID" || order.status === "DELIVERED") {
      actions.push(button(CID.orderResend(order.id), "Reenviar entrega", ButtonStyle.Secondary, "📨"));
      actions.push(button(CID.orderRefund(order.id), "Reembolsar", ButtonStyle.Danger, "↩️"));
    }
    if (RECOVERABLE_STATUSES.includes(order.status)) {
      actions.push(button(CID.orderRecover(order.id), "Recuperar (cliente pagou)", ButtonStyle.Success, "♻️"));
    }
    if (options.activation) actions.push(button(CID.activationOpen(order.id), "Ativação", ButtonStyle.Primary, "🚀"));
    actions.push(button(CID.customerView(order.user.discordId), "Ficha do cliente", ButtonStyle.Secondary, "👤"));
  }

  const nav = [];
  if (options.isOwner) {
    nav.push(button(CID.ordersList, "Meus pedidos", ButtonStyle.Secondary, "📋"));
    nav.push(button(CID.shopBrowse, "Ver produtos", ButtonStyle.Secondary, "🛍️"));
    if (options.supportEnabled) nav.push(button(CID.ticketOpen(order.id), "Preciso de ajuda", ButtonStyle.Secondary, "🎫"));
  }

  return {
    components: [
      card(orderStatusColor(order.status, options.color), [
        // O cliente vê o Kex com a cara do momento do pedido; a equipe vê só o texto.
        options.isOwner
          ? withCharacter(header, "kex", ORDER_MOODS[order.status])
          : text(header),
        divider(),
        text(itemsAndTotal(order)),
        text(
          facts([
            ["Status", statusLabel],
            ["Criado", discordTime(order.createdAt, "f")],
            order.status === "PENDING" && ["⏳ Pague até", `${discordTime(order.expiresAt, "t")} (${discordTime(order.expiresAt, "R")})`],
          ]),
        ),
        ...statusBlocks,
        actions.length > 0 && row(...actions),
        nav.length > 0 && row(...nav),
      ]),
    ],
  };
}

/** DM enviada assim que o pedido é criado: o PIX fica guardado no celular do cliente. */
export function orderPixDm(order: OrderWithItems, pix: PixInfo, deadlineNotice: string | null = null): View {
  return {
    components: [
      card(Colors.pix, [
        withCharacter(
          `## 💠 Pedido ${order.code}\n` +
            `Total: **${formatBRL(order.totalCents)}** · pague até ${discordTime(order.expiresAt, "t")} (${discordTime(order.expiresAt, "R")})`,
          "kex", "piscando",
        ),
        deadlineNotice ? text(deadlineNotice) : null,
        ...pixBlocks(order, pix),
        row(
          isAutomaticPayment(order)
            ? button(CID.orderCheck(order.id), "Verificar pagamento", ButtonStyle.Success, "🔄")
            : button(CID.orderPaid(order.id), "Já paguei", ButtonStyle.Success, "✅"),
          button(CID.orderPixCode(order.id), "Copia e cola", ButtonStyle.Primary, "📄"),
          button(CID.orderDetail(order.id), "Ver pedido", ButtonStyle.Secondary, "🧾"),
        ),
      ]),
    ],
  };
}

/** activations: planos da loja oficial ainda em ativação (o status mostra a etapa em vez de "Entregue"). */
export function ordersListView(orders: Order[], color: number, activations: Map<string, PlanActivation> = new Map()): View {
  const label = (o: Order) => {
    const activation = activations.get(o.id);
    return activation && isActivationOpen(activation) ? `💰 Pago · ${activationLabel(activation)}` : ORDER_STATUS_LABELS[o.status];
  };
  if (orders.length === 0) {
    return {
      components: [
        card(color, [
          withCharacter("## 📋 Meus pedidos\nVocê ainda não fez nenhum pedido.", "kex", "pensando"),
          row(button(CID.shopBrowse, "Ver produtos", ButtonStyle.Primary, "🛍️")),
        ]),
      ],
    };
  }

  const lines = orders.map(
    (o) => `\`${o.code}\` · ${label(o)} · **${formatBRL(o.totalCents)}** · ${discordTime(o.createdAt, "d")}`,
  );
  const select = new StringSelectMenuBuilder()
    .setCustomId(CID.ordersSelect)
    .setPlaceholder("Ver os detalhes de um pedido")
    .addOptions(
      orders.map((o) => ({
        label: o.code,
        value: o.id,
        description: truncate(`${label(o)} · ${formatBRL(o.totalCents)}`, 100),
      })),
    );
  const waiting = orders.filter((o) => o.status === "PENDING").length;

  return {
    components: [
      card(color, [
        text(
          `## 📋 Meus pedidos${waiting > 0 ? `\n💠 Você tem **${waiting}** ${waiting === 1 ? "pedido esperando" : "pedidos esperando"} o pagamento.` : ""}`,
        ),
        divider(),
        text(lines.join("\n")),
        row(select),
        row(button(CID.shopBrowse, "Ver produtos", ButtonStyle.Secondary, "🛍️")),
        text("-# Seus pedidos mais recentes."),
      ]),
    ],
  };
}

export function cancelOrderConfirmView(order: OrderWithItems): View {
  return {
    components: [
      card(Colors.warning, [
        text(
          `## Cancelar o pedido ${order.code}?\n` +
            "Os produtos voltam pro estoque e não dá pra desfazer.\n\n" +
            "⚠️ **Já fez o PIX?** Não cancela: volta e clica em **Já paguei**.",
        ),
        row(
          button(CID.orderCancelConfirm(order.id), "Sim, cancelar", ButtonStyle.Danger),
          button(CID.orderDetail(order.id), "Voltar", ButtonStyle.Secondary),
        ),
      ]),
    ],
  };
}

export function recoverOrderConfirmView(order: OrderWithItems): View {
  return {
    components: [
      card(Colors.warning, [
        text(
          `## ♻️ Recuperar o pedido ${order.code}?\n` +
            `Use isto quando o cliente **comprovou** o PIX de **${formatBRL(order.totalCents)}** depois que o pedido foi encerrado ` +
            `(${ORDER_STATUS_LABELS[order.status]}).\n\n` +
            "O estoque é reservado de novo, o pedido vira **pago** e o cliente recebe a entrega.",
        ),
        row(
          button(CID.orderRecoverConfirm(order.id), "Sim, recuperar e entregar", ButtonStyle.Success, "♻️"),
          button(CID.paymentReview(order.id), "Voltar", ButtonStyle.Secondary),
        ),
      ]),
    ],
  };
}
