// Telas dos tickets de suporte.
import { ButtonStyle } from "discord.js";
import { ORDER_STATUS_LABELS } from "../../modules/orders/order-status.js";
import { formatTicketNumber, ticketReasonLabel, type TicketWithRefs } from "../../modules/tickets/ticket.service.js";
import { formatBRL } from "../../utils/money.js";
import { discordTime, truncate } from "../../utils/text.js";
import { CID } from "../custom-ids.js";
import type { View } from "../types.js";
import { withCharacter } from "./characters.js";
import { Colors } from "./theme.js";
import { attachedFile, button, card, divider, facts, linkButton, row, text } from "./v2.js";

/** Denúncia de uma loja de cliente (só na central): o que mandar e o que fazer com o dinheiro. */
const REPORT_GUIDE =
  "### 🚨 Denúncia\n" +
  "Para a gente investigar, mande aqui:\n" +
  "• o nome da loja e o link (ou o ID) do servidor dela;\n" +
  "• o código do pedido (PED-...) e quando foi;\n" +
  "• prints do pagamento e da conversa com a loja.\n" +
  "**Pagou e não recebeu?** O dinheiro foi direto para a conta do vendedor, não para o Kernyx. " +
  "Peça a devolução pelo app do seu banco o quanto antes (no PIX, pelo **MED**, o mecanismo de devolução em caso de golpe) " +
  "e registre um boletim de ocorrência.\n" +
  "-# Equipe: confira a loja em `/config clientes` → ficha. Nada de dados pessoais do comprador fora deste ticket.";

/** Primeira mensagem dentro do canal do ticket. */
export function ticketWelcomeView(ticket: TicketWithRefs, color: number): View {
  const order = ticket.order;
  return {
    components: [
      card(ticket.claimedBy ? Colors.success : color, [
        withCharacter(
          `## 🎫 Ticket ${formatTicketNumber(ticket.number)}\n` +
            `Oi, <@${ticket.user.discordId}>! A equipe já foi avisada e vai te responder aqui.\n` +
            "Enquanto isso, manda todos os detalhes (prints, comprovante, links) que fica mais rápido.",
          "kex", "joinha",
        ),
        divider(),
        text(
          facts([
            ["Assunto", ticketReasonLabel(ticket.reason)],
            ["Aberto", discordTime(ticket.createdAt, "R")],
            ["Atendente", ticket.claimedBy ? `<@${ticket.claimedBy}>` : "_aguardando_"],
          ]),
        ),
        ticket.description && text(`**Descrição**\n>>> ${truncate(ticket.description, 1000)}`),
        ticket.reason === "report" && text(REPORT_GUIDE),
        order &&
          text(
            `**🧾 Pedido relacionado**\n\`${order.code}\` · ${ORDER_STATUS_LABELS[order.status]} · **${formatBRL(order.totalCents)}**` +
              (order.payerName ? `\nPagador informado: ${truncate(order.payerName, 100)}` : ""),
          ),
        row(
          button(CID.ticketClaim(ticket.id), ticket.claimedBy ? "Assumido" : "Assumir atendimento", ButtonStyle.Success, "✋").setDisabled(
            Boolean(ticket.claimedBy),
          ),
          button(CID.ticketClose(ticket.id), "Fechar ticket", ButtonStyle.Danger, "🔒"),
          ...(order ? [button(CID.paymentOpen(order.id), "Abrir pedido (equipe)", ButtonStyle.Secondary, "🧾")] : []),
        ),
        text("-# Quando resolver, qualquer um aqui pode fechar o ticket."),
      ]),
    ],
  };
}

/** Resposta ao cliente logo depois de abrir o ticket. */
export function ticketCreatedView(ticket: TicketWithRefs, channelUrl: string, backOrderId?: string): View {
  const buttons = [linkButton(channelUrl, "Abrir o ticket", "🎫")];
  if (backOrderId) buttons.push(button(CID.orderDetail(backOrderId), "Voltar ao pedido", ButtonStyle.Secondary, "⬅️"));
  return {
    components: [
      card(Colors.success, [
        withCharacter(
          `## 🎫 Ticket ${formatTicketNumber(ticket.number)} aberto\n` +
            "Criamos um canal só pra você e a equipe. Clica no botão pra ir até lá.",
          "kex", "joinha",
        ),
        row(...buttons),
      ]),
    ],
  };
}

export function ticketAlreadyOpenView(channelId: string, channelUrl: string): View {
  return {
    components: [
      card(Colors.warning, [
        text(`## 🎫 Você já tem um ticket aberto\nContinua a conversa em <#${channelId}>. Quando terminar, fecha o ticket por lá.`),
        row(linkButton(channelUrl, "Ir para o ticket", "🎫")),
      ]),
    ],
  };
}

export function ticketCloseConfirmView(ticket: TicketWithRefs): View {
  return {
    components: [
      card(Colors.warning, [
        text(`## Fechar o ticket ${formatTicketNumber(ticket.number)}?\nA conversa fica salva e o canal é apagado logo depois.`),
        row(button(CID.ticketCloseConfirm(ticket.id), "Sim, fechar", ButtonStyle.Danger, "🔒")),
      ]),
    ],
  };
}

export function ticketInactivityWarningView(ticket: TicketWithRefs, hours: number, graceHours: number): View {
  return {
    components: [
      card(Colors.warning, [
        withCharacter(
          `## ⏰ Ticket sem resposta há ${hours}h\n` +
            `<@${ticket.user.discordId}>, esse ticket **fecha sozinho em ${graceHours}h** se ninguém responder.\n` +
            "Se ainda precisa de ajuda, é só mandar mensagem aqui.",
          "kex", "pensando",
        ),
      ]),
    ],
  };
}

/** Registro do ticket fechado (canal de logs e DM do cliente), com o histórico anexado. */
export function ticketClosedView(
  ticket: TicketWithRefs,
  info: { messages: number; forCustomer: boolean; transcriptName?: string; reason?: string; customerWrote?: boolean },
): View {
  const minutes = ticket.closedAt ? Math.max(1, Math.round((ticket.closedAt.getTime() - ticket.createdAt.getTime()) / 60_000)) : 0;
  const duration = minutes >= 60 ? `${Math.floor(minutes / 60)}h ${minutes % 60}min` : `${minutes} min`;
  const closedBy =
    ticket.closedBy === "system" ? `🤖 Sistema${info.reason ? ` (${info.reason})` : ""}` : ticket.closedBy ? `<@${ticket.closedBy}>` : "—";

  return {
    components: [
      card(Colors.neutral, [
        text(
          `## 🔒 Ticket ${formatTicketNumber(ticket.number)} fechado` +
            (!info.forCustomer
              ? ""
              : info.customerWrote
                ? "\nValeu pelo contato! A conversa completa tá no arquivo abaixo, caso precise depois."
                : "\nSe ainda precisar de ajuda, é só abrir outro ticket." + (info.transcriptName ? " A conversa tá no arquivo abaixo." : "")),
        ),
        text(
          facts([
            ["Assunto", ticketReasonLabel(ticket.reason)],
            ["Duração", duration],
            ["Mensagens", String(info.messages)],
            !info.forCustomer && ["Cliente", `<@${ticket.user.discordId}> (${ticket.user.username})`],
            !info.forCustomer && ["Atendente", ticket.claimedBy ? `<@${ticket.claimedBy}>` : "—"],
            !info.forCustomer && ["Fechado por", closedBy],
            !info.forCustomer && ticket.order ? ["Pedido", `\`${ticket.order.code}\``] : null,
          ]),
        ),
        info.transcriptName && attachedFile(info.transcriptName),
      ]),
    ],
  };
}
