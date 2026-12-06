// Telas do canal do pedido: abertura, atalho no carrinho, aviso de fechamento e registro para a equipe.
import { ButtonStyle } from "discord.js";
import { discordTime } from "../../utils/text.js";
import { CID } from "../custom-ids.js";
import type { View } from "../types.js";
import { withCharacter } from "./characters.js";
import { Colors } from "./theme.js";
import { attachedFile, button, card, facts, linkButton, row, text } from "./v2.js";

/** Linha que abre a primeira mensagem do canal do pedido (marca o cliente). */
export function orderChannelIntro(discordId: string, code: string): string {
  return `🔔 <@${discordId}>, esse é o canal do seu pedido **${code}**. Só você e a equipe veem ele.`;
}

/** No canal de carrinho, no lugar do PIX: o pagamento continua no canal do pedido. */
export function orderChannelRedirectView(code: string, channelId: string, channelUrl: string): View {
  return {
    components: [
      card(Colors.success, [
        withCharacter(
          `## ✅ Pedido **${code}** criado!\nOs produtos estão guardados pra você. O pagamento continua em <#${channelId}>.\n` +
            "-# Esse canal do carrinho fecha sozinho em alguns minutos.",
          "kex", "joinha",
        ),
        row(linkButton(channelUrl, "Ir pro pedido", "💳")),
      ]),
    ],
  };
}

/** Depois da entrega: o canal do pedido fecha sozinho. */
export function orderChannelClosingView(closeAt: Date, supportEnabled: boolean): View {
  return {
    components: [
      card(Colors.success, [
        withCharacter(
          "## ✅ Pedido entregue\n" +
            `Esse canal fecha sozinho ${discordTime(closeAt, "R")}. A entrega também foi pro seu privado e fica em **Meus pedidos**.` +
            (supportEnabled ? "\n-# Precisou de ajuda depois? É só abrir um ticket na loja." : ""),
          "kex", "comemorando",
        ),
        row(button(CID.orderChannelClose, "Fechar agora", ButtonStyle.Secondary, "🔒")),
      ]),
    ],
  };
}

/** Pedido que acabou sem entrega (cancelado, vencido, recusado ou reembolsado): o canal fecha sozinho. */
export function orderChannelFinishedView(statusLabel: string, closeAt: Date): View {
  return {
    components: [
      card(Colors.neutral, [
        text(`## 🔒 Pedido ${statusLabel}\nEsse canal fecha sozinho ${discordTime(closeAt, "R")}. O pedido continua em **Meus pedidos**.`),
        row(button(CID.orderChannelClose, "Fechar agora", ButtonStyle.Secondary, "🔒")),
      ]),
    ],
  };
}

/** Aviso no canal ao fechar: quem fechou e, se o pedido foi entregue, o agradecimento. */
export function orderChannelClosingNowText(seconds: number, info: { closedBy: string; delivered: boolean }): string {
  const who = info.closedBy === "system" ? "automaticamente" : `por <@${info.closedBy}>`;
  return `🔒 Canal do pedido fechado ${who}. Ele será apagado em ${seconds} segundos.` + (info.delivered ? " Valeu pela compra!" : "");
}

/** Registro no canal de logs, com o histórico anexado. */
export function orderChannelClosedLogView(info: {
  code: string;
  discordId: string;
  username: string;
  reason: string;
  openedAt: Date;
  messages: number;
  transcriptName?: string;
}): View {
  return {
    components: [
      card(Colors.neutral, [
        text(`## 💳 Canal do pedido ${info.code} fechado`),
        text(
          facts([
            ["Cliente", `<@${info.discordId}> (${info.username})`],
            ["Motivo", info.reason],
            ["Aberto", discordTime(info.openedAt, "R")],
            ["Mensagens do cliente", String(info.messages)],
          ]),
        ),
        info.transcriptName && attachedFile(info.transcriptName),
      ]),
    ],
  };
}

export function notOrderOwnerView(): View {
  return { components: [card(Colors.warning, [text("🔒 Esse canal é do cliente deste pedido. Só ele e a equipe podem fechar.")])] };
}
