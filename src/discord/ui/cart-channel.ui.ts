// Telas do canal de carrinho: atalho para o canal, aviso de fechamento e registro para a equipe.
import { ButtonStyle } from "discord.js";
import { discordTime } from "../../utils/text.js";
import { CID } from "../custom-ids.js";
import type { View } from "../types.js";
import { withCharacter } from "./characters.js";
import { Colors } from "./theme.js";
import { attachedFile, button, card, facts, linkButton, row, text } from "./v2.js";

/** Resposta (só para quem clicou) quando a compra continua no canal do cliente. */
export function cartChannelRedirectView(channelId: string, channelUrl: string, created: boolean): View {
  return {
    components: [
      card(Colors.success, [
        withCharacter(
          created
            ? `## 🛒 Seu canal de compra tá pronto\nContinua em <#${channelId}>. Só você e a equipe veem esse canal.`
            : `## 🛒 Tá no seu canal de compra\nContinua em <#${channelId}>.`,
          "kex", "joinha",
        ),
        row(linkButton(channelUrl, "Ir pro canal", "🛒")),
      ]),
    ],
  };
}

/** Linha que abre a primeira mensagem do canal (marca o cliente). */
export function cartChannelIntro(discordId: string): string {
  return `🔔 <@${discordId}>, esse é o seu canal de compra. Só você e a equipe veem ele.`;
}

/** Depois da entrega: o canal fecha sozinho. */
export function cartChannelClosingView(closeAt: Date, supportEnabled: boolean): View {
  return {
    components: [
      card(Colors.success, [
        withCharacter(
          "## ✅ Tudo certo por aqui\n" +
            `Esse canal fecha sozinho ${discordTime(closeAt, "R")}. Sua entrega também foi pro seu privado e fica em **Meus pedidos**.` +
            (supportEnabled ? "\n-# Precisou de ajuda depois? É só abrir um ticket na loja." : ""),
          "kex", "comemorando",
        ),
        row(button(CID.cartChannelClose, "Fechar agora", ButtonStyle.Secondary, "🔒")),
      ]),
    ],
  };
}

/** Aviso no canal ao fechar: quem fechou e, só se houve compra paga, o agradecimento. */
export function cartChannelClosingNowText(seconds: number, info: { closedBy: string; purchased: boolean }): string {
  const who = info.closedBy === "system" ? "automaticamente" : `por <@${info.closedBy}>`;
  return `🔒 Canal fechado ${who}. Ele será apagado em ${seconds} segundos.` + (info.purchased ? " Valeu pela compra!" : "");
}

/** Registro no canal de logs, com o histórico anexado. */
export function cartChannelClosedLogView(info: {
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
        text("## 🛒 Canal de carrinho fechado"),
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

export function notCartOwnerView(): View {
  return {
    components: [
      card(Colors.warning, [
        text("Esses botões são do cliente deste canal. Pra comprar você mesmo, usa a loja."),
      ]),
    ],
  };
}
