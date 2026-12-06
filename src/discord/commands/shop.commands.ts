// Comandos para clientes: /loja, /produtos, /comprar, /carrinho, /meus-pedidos, /pedido, /suporte e /ping.
import {
  InteractionContextType,
  MessageFlags,
  SlashCommandBuilder,
  type AutocompleteInteraction,
  type ChatInputCommandInteraction,
} from "discord.js";
import { getOrderByCodeForViewer } from "../../modules/orders/order.service.js";
import { currentPriceCents } from "../../modules/products/pricing.js";
import { searchProducts } from "../../modules/products/product.service.js";
import { formatBRL } from "../../utils/money.js";
import { truncate } from "../../utils/text.js";
import { showCart } from "../interactions/cart.handlers.js";
import { showTicketForm } from "../interactions/ticket.handlers.js";
import { isStaff } from "../permissions.js";
import { openView } from "../respond.js";
import { orderViewFor, ordersScreen } from "../screens/order.screens.js";
import { categoriesScreen, homeScreen, productScreen } from "../screens/shop.screens.js";
import type { SlashCommand } from "../types.js";
import { brandText } from "../ui/icons.js";

export const pingCommand: SlashCommand = {
  data: new SlashCommandBuilder()
    .setName("ping")
    .setDescription("Verifica se o bot está online")
    .setContexts(InteractionContextType.Guild),
  async execute(interaction) {
    await interaction.reply({
      content: brandText(`🏓 Pong! Latência: ${Math.round(interaction.client.ws.ping)} ms`),
      flags: MessageFlags.Ephemeral,
    });
  },
};

export const lojaCommand: SlashCommand = {
  data: new SlashCommandBuilder()
    .setName("loja")
    .setDescription("Abre a loja")
    .setContexts(InteractionContextType.Guild),
  execute: (interaction) => openView(interaction, homeScreen),
};

export const produtosCommand: SlashCommand = {
  data: new SlashCommandBuilder()
    .setName("produtos")
    .setDescription("Mostra as categorias e produtos disponíveis")
    .setContexts(InteractionContextType.Guild),
  execute: (interaction) => openView(interaction, () => categoriesScreen()),
};

export const comprarCommand: SlashCommand = {
  data: new SlashCommandBuilder()
    .setName("comprar")
    .setDescription("Busca um produto para comprar")
    .setContexts(InteractionContextType.Guild)
    .addStringOption((o) =>
      o.setName("produto").setDescription("Digite o nome do produto").setRequired(true).setAutocomplete(true),
    ),
  execute: (interaction: ChatInputCommandInteraction) =>
    openView(interaction, () => productScreen(interaction.options.getString("produto", true))),
  async autocomplete(interaction: AutocompleteInteraction) {
    const query = interaction.options.getFocused().slice(0, 100);
    const products = await searchProducts(query, { shopOnly: true });
    await interaction.respond(
      products.map((p) => ({ name: truncate(`${p.name} — ${formatBRL(currentPriceCents(p))}`, 100), value: p.id })),
    );
  },
};

export const carrinhoCommand: SlashCommand = {
  data: new SlashCommandBuilder()
    .setName("carrinho")
    .setDescription("Mostra o seu carrinho de compras")
    .setContexts(InteractionContextType.Guild),
  execute: (interaction) => showCart(interaction),
};

export const meusPedidosCommand: SlashCommand = {
  data: new SlashCommandBuilder()
    .setName("meus-pedidos")
    .setDescription("Mostra os seus pedidos")
    .setContexts(InteractionContextType.Guild),
  execute: (interaction) => openView(interaction, () => ordersScreen(interaction.user.id)),
};

export const pedidoCommand: SlashCommand = {
  data: new SlashCommandBuilder()
    .setName("pedido")
    .setDescription("Consulta um pedido pelo código")
    .setContexts(InteractionContextType.Guild)
    .addStringOption((o) =>
      o.setName("codigo").setDescription("Código do pedido (ex.: PED-7K3F9Q2M)").setRequired(true).setMaxLength(20),
    ),
  execute: (interaction) =>
    openView(interaction, async () => {
      const viewer = { discordId: interaction.user.id, isStaff: await isStaff(interaction) };
      const order = await getOrderByCodeForViewer(interaction.options.getString("codigo", true), viewer);
      return orderViewFor(order, viewer);
    }),
};

export const suporteCommand: SlashCommand = {
  data: new SlashCommandBuilder()
    .setName("suporte")
    .setDescription("Abre um ticket para falar com a equipe da loja")
    .setContexts(InteractionContextType.Guild),
  execute: (interaction) => showTicketForm(interaction),
};
