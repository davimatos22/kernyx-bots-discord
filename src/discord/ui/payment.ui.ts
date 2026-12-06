// Telas do pagamento por PIX: conferência da equipe, entrega e avisos ao cliente.
import { AttachmentBuilder, ButtonStyle } from "discord.js";
import QRCode from "qrcode";
import type { OrderDelivery } from "../../modules/orders/payment.service.js";
import type { OrderWithItems } from "../../modules/orders/order.service.js";
import { ORDER_STATUS_LABELS } from "../../modules/orders/order-status.js";
import { normalizeTxid } from "../../modules/payments/pix-code.js";
import { formatBRL } from "../../utils/money.js";
import { discordTime, truncate } from "../../utils/text.js";
import { CID } from "../custom-ids.js";
import type { View } from "../types.js";
import { type Mood, withCharacter } from "./characters.js";
import { reportLine } from "./common.js";
import { Colors } from "./theme.js";
import { attachedFile, button, card, divider, facts, row, text } from "./v2.js";

/** Gera a imagem PNG do QR code a partir do "copia e cola". */
export async function pixQrAttachment(code: string, orderCode: string): Promise<AttachmentBuilder> {
  const png = await QRCode.toBuffer(code, { type: "png", errorCorrectionLevel: "M", margin: 2, width: 360 });
  return new AttachmentBuilder(png, { name: `pix-${orderCode.toLowerCase()}.png` });
}

function itemsText(order: OrderWithItems): string {
  return truncate(order.items.map((i) => `• ${i.quantity}x ${i.productName} — ${formatBRL(i.totalCents)}`).join("\n"), 1000);
}

function valueText(order: OrderWithItems): string {
  return order.discountCents > 0
    ? `**${formatBRL(order.totalCents)}** (cupom ${order.couponCode}: -${formatBRL(order.discountCents)})`
    : `**${formatBRL(order.totalCents)}**`;
}

// ---------------------------------------------------------------------
// Equipe
// ---------------------------------------------------------------------

/** Mensagem enviada ao canal da equipe quando o cliente clica em "Já paguei". */
export function paymentReviewView(order: OrderWithItems, info: { proofName?: string | null } = {}): View {
  const proof =
    info.proofName === undefined ? "—" : info.proofName ? `📎 enviado (mensagem logo abaixo)` : "não enviado";
  return {
    components: [
      card(Colors.warning, [
        text(
          `## 💳 Conferir pagamento · ${order.code}\n` +
            `<@${order.user.discordId}> informou que pagou **${formatBRL(order.totalCents)}**` +
            `${order.payerName ? ` em nome de **${truncate(order.payerName, 100)}**` : ""}.\n` +
            "Abra o app do banco e confira se o PIX entrou. **Não confirme só pelo comprovante.**",
        ),
        divider(),
        text(
          facts([
            ["Cliente", `${order.user.username} (${order.user.discordId})`],
            ["Valor", valueText(order)],
            ["Pagador", order.payerName ? truncate(order.payerName, 100) : "—"],
            ["Comprovante", proof],
            ["Identificador do PIX", `${order.code} (${normalizeTxid(order.code)})`],
            ["Pedido criado", discordTime(order.createdAt, "R")],
          ]),
        ),
        text(`**Itens**\n${itemsText(order)}`),
        row(
          button(CID.paymentApprove(order.id), "Confirmar pagamento", ButtonStyle.Success, "✅"),
          button(CID.paymentReject(order.id), "Recusar", ButtonStyle.Danger, "✖️"),
          button(CID.customerView(order.user.discordId), "Ficha do cliente", ButtonStyle.Secondary, "👤"),
        ),
      ]),
    ],
  };
}

export function paymentRejectConfirmView(order: OrderWithItems): View {
  return {
    components: [
      card(Colors.danger, [
        text(
          `## Recusar o pagamento do pedido ${order.code}?\n` +
            `Use isto só se o PIX de **${formatBRL(order.totalCents)}** NÃO entrou na conta.\n` +
            "O pedido será marcado como falho, o estoque volta e o cliente recebe um aviso.",
        ),
        row(
          button(CID.paymentRejectConfirm(order.id), "Sim, recusar", ButtonStyle.Danger),
          button(CID.paymentReview(order.id), "Voltar", ButtonStyle.Secondary),
        ),
      ]),
    ],
  };
}

/** Como a mensagem da equipe fica depois de uma decisão. */
export function paymentDecisionView(
  order: OrderWithItems,
  info: { staffId: string; title?: string; customerNotified?: boolean; delivery?: OrderDelivery },
): View {
  const paid = order.status === "PAID" || order.status === "DELIVERED";
  const color =
    order.status === "DELIVERED" ? Colors.success : paid ? Colors.info : order.status === "REFUNDED" ? Colors.neutral : Colors.danger;
  const title =
    info.title ?? (paid ? "✅ Pagamento confirmado" : order.status === "REFUNDED" ? "↩️ Pedido reembolsado" : "✖️ Pagamento recusado");

  const blocks = [];
  if (order.status === "PAID") {
    const manual = info.delivery?.lines
      .filter((l) => l.contents.length === 0 && l.files.length === 0)
      .map((l) => `• ${l.quantity}x ${l.productName}`);
    blocks.push(
      text(
        "### 📦 Entrega manual pendente\n" +
          `${manual && manual.length > 0 ? manual.join("\n") : "Itens deste pedido"}\n` +
          "Entregue ao cliente e depois clique em **Marcar como entregue**.",
      ),
    );
  }
  if (order.status === "DELIVERED") blocks.push(text("📦 **Entregue ao cliente.** ✨"));
  if (order.status === "REFUNDED") {
    blocks.push(
      text(
        (order.paymentMethod === "MERCADO_PAGO"
          ? "↩️ **O Mercado Pago devolveu o PIX ao cliente** (pode levar alguns minutos para cair)."
          : "↩️ **Lembre-se de devolver o PIX pelo app do banco.**") +
          (order.refundReason ? `\nMotivo: ${truncate(order.refundReason, 200)}` : ""),
      ),
    );
  }
  if (info.customerNotified === false) {
    blocks.push(
      text("⚠️ Não consegui mandar mensagem privada ao cliente (DMs fechadas). Ele pode ver tudo em **Meus pedidos**."),
    );
  }

  const actions = [];
  if (order.status === "PAID") actions.push(button(CID.paymentDelivered(order.id), "Marcar como entregue", ButtonStyle.Success, "📦"));
  if (paid && info.customerNotified === false) {
    actions.push(button(CID.orderResend(order.id), "Reenviar entrega", ButtonStyle.Secondary, "📨"));
  }
  if (order.status === "FAILED") {
    actions.push(button(CID.orderRecover(order.id), "Recuperar (cliente pagou)", ButtonStyle.Success, "♻️"));
    actions.push(button(CID.customerBlock(order.user.discordId), "Bloquear cliente", ButtonStyle.Danger, "🚫"));
  }
  actions.push(button(CID.customerView(order.user.discordId), "Ficha do cliente", ButtonStyle.Secondary, "👤"));

  return {
    components: [
      card(color, [
        text(`## ${title} · ${order.code}`),
        text(
          facts([
            ["Cliente", `<@${order.user.discordId}> (${order.user.username})`],
            ["Valor", valueText(order)],
            ["Status", ORDER_STATUS_LABELS[order.status]],
            ["Por", `${info.staffId === "mercadopago" ? "Mercado Pago (automático)" : `<@${info.staffId}>`} ${discordTime(new Date(), "R")}`],
          ]),
        ),
        text(`**Itens**\n${itemsText(order)}`),
        ...blocks,
        row(...actions),
      ]),
    ],
  };
}

/** Aviso à equipe: um "Já paguei" está esperando conferência há muito tempo. */
export function staffPaymentAlertView(order: OrderWithItems, minutes: number): View {
  return {
    components: [
      card(Colors.warning, [
        text(
          `## ⏰ Pagamento esperando conferência\n` +
            `O pedido **${order.code}** (${formatBRL(order.totalCents)}) de <@${order.user.discordId}> ` +
            `aguarda conferência há mais de **${minutes} minutos**.`,
        ),
        row(button(CID.paymentOpen(order.id), "Abrir pedido", ButtonStyle.Primary, "🔎")),
      ]),
    ],
  };
}

/** Aviso à equipe: estoque baixo depois de uma venda. */
export function lowStockAlertView(products: { name: string; available: number }[]): View {
  return {
    components: [
      card(Colors.warning, [
        text(
          "## ⚠️ Estoque baixo\n" +
            products
              .map((p) => `${p.available <= 0 ? "❌ **esgotado**" : `🟡 restam **${p.available}**`} · ${truncate(p.name, 80)}`)
              .join("\n") +
            "\n-# Reponha com /admin estoque definir ou /admin estoque chaves.",
        ),
      ]),
    ],
  };
}

// ---------------------------------------------------------------------
// Cliente
// ---------------------------------------------------------------------

/** Nome único para cada anexo da mesma mensagem. */
function attachmentName(index: number, name: string): string {
  return `${index + 1}-${name}`.replace(/\s+/g, "_").slice(0, 100);
}

/**
 * O que o cliente recebeu. Conteúdo sensível: só em DM ou mensagem efêmera.
 * Arquivos de entrega vão anexados; entregas muito longas viram um .txt.
 */
export function deliveryView(
  order: OrderWithItems,
  delivery: OrderDelivery,
  color: number,
  options: { files?: { id: string; name: string; data: Buffer }[]; withBackButton?: boolean } = {},
): View {
  const files: AttachmentBuilder[] = [];
  const fileNames = new Map<string, string>();
  for (const [index, file] of (options.files ?? []).slice(0, 9).entries()) {
    const name = attachmentName(index, file.name);
    fileNames.set(file.id, name);
    files.push(new AttachmentBuilder(file.data, { name }));
  }

  const blocks = delivery.lines.map((line) => {
    const title = `**${line.quantity}x ${line.productName}**`;
    const parts = [title];
    if (line.contents.length > 0) parts.push(`\`\`\`\n${line.contents.join("\n")}\n\`\`\``);
    for (const file of line.files) parts.push(`📎 ${file.name} (anexado abaixo)`);
    if (line.role) {
      parts.push(
        line.role.expiresAt
          ? `🎖️ Seu cargo no servidor está ativo até ${discordTime(line.role.expiresAt, "d")} (${discordTime(line.role.expiresAt, "R")}).`
          : "🎖️ Seu cargo no servidor está ativo, para sempre.",
      );
    }
    if (line.contents.length === 0 && line.files.length === 0 && !line.role) {
      parts.push(order.status === "DELIVERED" ? "✅ Entregue pela equipe." : "🤝 A equipe vai entregar este item em breve.");
    }
    return parts.join("\n");
  });

  let body = blocks.join("\n\n");
  if (body.length > 3000) {
    // Muitas chaves: o conteúdo completo vai num arquivo para não cortar nada.
    const fullText = delivery.lines
      .map((l) => [`${l.quantity}x ${l.productName}`, ...l.contents, ...l.files.map((f) => `[arquivo] ${f.name}`)].join("\n"))
      .join("\n\n");
    const name = `entrega-${order.code.toLowerCase()}.txt`;
    files.push(new AttachmentBuilder(Buffer.from(fullText, "utf8"), { name }));
    fileNames.set("__full__", name);
    body = `${truncate(body, 1500)}\n\n📄 **A entrega completa está no arquivo ${name}**, anexado abaixo.`;
  }

  return {
    components: [
      card(color, [
        text(`## 📦 Entrega do pedido ${order.code}`),
        divider(),
        text(body),
        ...[...fileNames.values()].map((name) => attachedFile(name)),
        text("-# 🔒 Guarda essas informações e não passa pra ninguém."),
        options.withBackButton !== false && row(button(CID.orderDetail(order.id), "Voltar ao pedido", ButtonStyle.Secondary, "⬅️")),
      ]),
    ],
    files,
  };
}

export function paymentConfirmedDm(
  order: OrderWithItems,
  delivery: OrderDelivery,
  color: number,
  options: { files?: { id: string; name: string; data: Buffer }[]; recovered?: boolean } = {},
): View {
  const header = card(Colors.success, [
    withCharacter(
      `## ✅ ${options.recovered ? "Pedido recuperado" : "Pagamento confirmado"} · ${order.code}\n` +
        `Recebemos seu PIX de **${formatBRL(order.totalCents)}**. Valeu pela compra!\n` +
        (delivery.complete ? "Seus itens estão logo abaixo." : "Os itens com entrega manual chegam já já."),
      "kex", "comemorando",
    ),
  ]);
  const body = deliveryView(order, delivery, color, { files: options.files, withBackButton: false });
  return { components: [header, ...body.components], files: body.files };
}

function simpleDm(color: number, content: string, mood: Mood): View {
  return { components: [card(color, [withCharacter(content, "kex", mood)])] };
}

/** reportUrl: link para denunciar a loja ao Kernyx (só nos bots dos clientes do Kernyx). */
export function paymentRejectedDm(order: OrderWithItems, reportUrl: string | null = null): View {
  return simpleDm(
    Colors.danger,
    `## ❌ Não encontramos seu pagamento · ${order.code}\n` +
      `A equipe não achou o PIX de **${formatBRL(order.totalCents)}** desse pedido, então ele foi cancelado.\n` +
      "Se você pagou, abre um ticket na loja e manda o comprovante." +
      (reportUrl ? `\n${reportLine(reportUrl)}` : ""),
    "surpreso",
  );
}

export function paymentTimedOutDm(orderCode: string, reportUrl: string | null = null): View {
  return simpleDm(
    Colors.warning,
    `## ⏳ Pagamento não confirmado · ${orderCode}\n` +
      "A equipe não conseguiu confirmar seu pagamento a tempo e o pedido foi encerrado.\n" +
      "**Se você pagou, fica tranquilo:** abre um ticket com o comprovante que a equipe recupera o pedido." +
      (reportUrl ? `\n${reportLine(reportUrl)}` : ""),
    "surpreso",
  );
}

export function orderDeliveredDm(order: OrderWithItems): View {
  return simpleDm(
    Colors.success,
    `## 📦 Pedido entregue · ${order.code}\nA equipe marcou seu pedido como entregue. Aproveita!\nQualquer dúvida, é só abrir um ticket.`,
    "comemorando",
  );
}

export function orderRefundedDm(order: OrderWithItems): View {
  return simpleDm(
    Colors.neutral,
    `## ↩️ Reembolso registrado · ${order.code}\n` +
      `O pedido de **${formatBRL(order.totalCents)}** foi reembolsado. A equipe faz a devolução do PIX.` +
      (order.refundReason ? `\nMotivo: ${truncate(order.refundReason, 200)}` : ""),
    "pensando",
  );
}

export function orderReminderDm(order: { id: string; code: string; totalCents: number; expiresAt: Date }): View {
  return {
    components: [
      card(Colors.warning, [
        withCharacter(
          `## ⏰ Seu pedido ${order.code} expira ${discordTime(order.expiresAt, "R")}\n` +
            `Ainda não recebemos o aviso de pagamento de **${formatBRL(order.totalCents)}**.\n` +
            "Clica em **Ver pedido** aqui embaixo: lá estão o QR code e o botão para avisar que já pagou.",
          "kex",
          "pensando",
        ),
        row(button(CID.orderDetail(order.id), "Ver pedido", ButtonStyle.Primary, "🧾")),
      ]),
    ],
  };
}

export function orderExpiredDm(orderCode: string): View {
  return simpleDm(
    Colors.neutral,
    `## ⌛ Pedido expirado · ${orderCode}\n` +
      "O prazo pra pagar acabou e os produtos voltaram pro estoque.\n" +
      "Se ainda quiser, é só fazer um pedido novo na loja.",
    "dormindo",
  );
}

// ---------------------------------------------------------------------
// Cargos com prazo
// ---------------------------------------------------------------------

export function roleReminderDm(input: { productName: string; productId: string; expiresAt: Date }): View {
  return {
    components: [
      card(Colors.warning, [
        withCharacter(
          `## ⏰ ${truncate(input.productName, 80)} acaba ${discordTime(input.expiresAt, "R")}\n` +
            `Seu cargo vale até ${discordTime(input.expiresAt, "f")}. Se renovar antes, os dias novos somam com os que faltam.`,
          "kex",
          "pensando",
        ),
        row(button(CID.cartBuyNow(input.productId), "Renovar agora", ButtonStyle.Success, "🔄")),
      ]),
    ],
  };
}

export function roleExpiredDm(input: { productName: string; productId: string }): View {
  return {
    components: [
      card(Colors.neutral, [
        withCharacter(
          `## ⌛ ${truncate(input.productName, 80)} acabou\nO prazo terminou e o cargo saiu da sua conta. Quer continuar? É só renovar.`,
          "kex",
          "dormindo",
        ),
        row(button(CID.cartBuyNow(input.productId), "Renovar", ButtonStyle.Success, "🔄")),
      ]),
    ],
  };
}

// ---------------------------------------------------------------------
// Avisos de reposição e carrinho esquecido
// ---------------------------------------------------------------------

export function stockBackDm(input: { productId: string; name: string; priceCents: number; available: number | null }): View {
  return {
    components: [
      card(Colors.success, [
        withCharacter(
          `## 🔔 ${truncate(input.name, 80)} voltou!\n` +
            `Você pediu pra eu avisar. Tá por **${formatBRL(input.priceCents)}**` +
            (input.available !== null ? ` e tem **${input.available}** em estoque, então corre.` : "."),
          "kex",
          "joinha",
        ),
        row(button(CID.cartBuyNow(input.productId), "Comprar agora", ButtonStyle.Success, "⚡")),
      ]),
    ],
  };
}

export function abandonedCartDm(input: { items: { name: string; quantity: number }[]; totalCents: number }): View {
  const list = input.items
    .slice(0, 10)
    .map((i) => `• ${i.quantity}x ${truncate(i.name, 80)}`)
    .join("\n");
  return {
    components: [
      card(Colors.info, [
        withCharacter(
          `## 🛒 Esqueceu alguma coisa?\nSeu carrinho ainda tá guardado:\n${list}${input.items.length > 10 ? "\n• ..." : ""}\n` +
            `Total: **${formatBRL(input.totalCents)}**`,
          "kex",
          "piscando",
        ),
        row(
          button(CID.cartCheckout, "Finalizar compra", ButtonStyle.Success, "✅"),
          button(CID.cartView, "Ver carrinho", ButtonStyle.Secondary, "🛒"),
        ),
        text("-# Preço e estoque são confirmados quando você fecha o pedido."),
      ]),
    ],
  };
}
