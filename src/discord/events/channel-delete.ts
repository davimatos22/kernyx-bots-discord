// Se alguém apagar à mão o canal de um ticket ou de um carrinho, o registro é encerrado no banco.
import { Events, type Client } from "discord.js";
import { logger } from "../../lib/logger.js";
import { closeTicketByChannel, formatTicketNumber } from "../../modules/tickets/ticket.service.js";
import { onCartChannelDeleted } from "../cart-channels.js";
import { onOrderChannelDeleted } from "../order-channels.js";

export function registerChannelDeleteEvent(client: Client): void {
  client.on(Events.ChannelDelete, (channel) => {
    closeTicketByChannel(channel.id)
      .then((ticket) => {
        if (ticket) logger.info(`🎫 Ticket ${formatTicketNumber(ticket.number)} encerrado: o canal foi apagado.`);
      })
      .catch((err: unknown) => logger.warn({ err }, "Falha ao encerrar ticket de canal apagado."));
    onCartChannelDeleted(channel.id).catch((err: unknown) => logger.warn({ err }, "Falha ao esquecer canal de carrinho apagado."));
    onOrderChannelDeleted(channel.id).catch((err: unknown) => logger.warn({ err }, "Falha ao esquecer canal de pedido apagado."));
  });
}
