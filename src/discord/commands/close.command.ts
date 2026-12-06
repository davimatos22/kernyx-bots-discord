// /fechar: fecha o canal de carrinho, de pedido ou de ticket onde a pessoa está, com as mesmas regras dos botões
// (o cliente do canal ou a equipe; o ticket pergunta antes). Serve quando a mensagem com o botão ficou
// lá em cima ou foi apagada.
import { InteractionContextType, SlashCommandBuilder } from "discord.js";
import { closeCartChannelHere } from "../cart-channels.js";
import { closeTicketHere } from "../interactions/ticket.handlers.js";
import { closeOrderChannelHere } from "../order-channels.js";
import { replyView } from "../respond.js";
import type { SlashCommand } from "../types.js";
import { messageView } from "../ui/common.js";

export const fecharCommand: SlashCommand = {
  data: new SlashCommandBuilder()
    .setName("fechar")
    .setDescription("Fecha este canal de carrinho, de pedido ou de ticket")
    .setContexts(InteractionContextType.Guild),
  async execute(interaction) {
    if (await closeCartChannelHere(interaction)) return;
    if (await closeOrderChannelHere(interaction)) return;
    if (await closeTicketHere(interaction)) return;
    await replyView(interaction, messageView("info", "🔒 Use `/fechar` dentro de um canal de carrinho, de pedido ou de ticket."));
  },
};
