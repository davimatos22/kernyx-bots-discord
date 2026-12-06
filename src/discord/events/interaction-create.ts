// Ponto de entrada de TODAS as interações (comandos, botões, menus e formulários).
import { Events, MessageFlags, type Client, type Interaction } from "discord.js";
import { INTERACTION_COOLDOWN_MS } from "../../config/constants.js";
import { env } from "../../config/env.js";
import { logger } from "../../lib/logger.js";
import { guardCartChannelInteraction } from "../cart-channels.js";
import { commandMap } from "../commands/index.js";
import { hitCooldown } from "../cooldown.js";
import { handleInteractionError } from "../error-handler.js";
import { isAllowedInDm, routeButton, routeModal, routeSelect } from "../interactions/router.js";
import { brandText } from "../ui/icons.js";

/** Na DM só funcionam os botões das mensagens que o próprio bot mandou ao cliente (PIX e avaliação). */
function isAllowedHere(interaction: Interaction): boolean {
  if (interaction.inGuild()) return interaction.guildId === env.DISCORD_GUILD_ID;
  return (interaction.isButton() || interaction.isStringSelectMenu() || interaction.isModalSubmit()) && isAllowedInDm(interaction.customId);
}

async function handle(interaction: Interaction): Promise<void> {
  // O bot só atende o servidor configurado.
  if (!isAllowedHere(interaction)) {
    if (interaction.isRepliable()) {
      await interaction.reply({ content: "Este bot só funciona no servidor da loja.", flags: MessageFlags.Ephemeral });
    }
    return;
  }

  if (interaction.isChatInputCommand()) {
    const command = commandMap.get(interaction.commandName);
    if (!command) {
      await interaction.reply({
        content: "Esse comando mudou. Espera 1 minuto e tenta de novo; se continuar, fale com o suporte.",
        flags: MessageFlags.Ephemeral,
      });
      return;
    }
    logger.debug({ user: interaction.user.id, command: interaction.commandName }, "Comando recebido.");
    await command.execute(interaction);
    return;
  }

  if (interaction.isAutocomplete()) {
    await commandMap.get(interaction.commandName)?.autocomplete?.(interaction);
    return;
  }

  if (interaction.isButton() || interaction.isStringSelectMenu() || interaction.isModalSubmit()) {
    // Proteção contra cliques repetidos.
    if (hitCooldown(interaction.user.id, "component", INTERACTION_COOLDOWN_MS) > 0) {
      await interaction.reply({ content: brandText("⏳ Calma! Espera um instante."), flags: MessageFlags.Ephemeral });
      return;
    }
    // Nos canais de carrinho, só o dono usa os botões de compra.
    if (!(await guardCartChannelInteraction(interaction))) return;
    if (interaction.isButton()) return routeButton(interaction);
    if (interaction.isStringSelectMenu()) return routeSelect(interaction);
    return routeModal(interaction);
  }
}

/** Cliques sendo atendidos agora (o desligamento espera eles terminarem). */
const inFlight = new Set<Promise<void>>();

/** Atende uma interação; erros viram o aviso amigável. (Os testes de ponta a ponta usam direto.) */
export function handleInteraction(interaction: Interaction): Promise<void> {
  const work = handle(interaction).catch((error: unknown) => handleInteractionError(interaction, error));
  inFlight.add(work);
  void work.finally(() => inFlight.delete(work));
  return work;
}

/** Espera os cliques em andamento terminarem (no máximo `timeoutMs`). */
export async function waitForInteractions(timeoutMs: number): Promise<void> {
  if (inFlight.size === 0) return;
  await Promise.race([Promise.allSettled([...inFlight]), new Promise((resolve) => setTimeout(resolve, timeoutMs).unref())]);
}

export function registerInteractionEvent(client: Client): void {
  client.on(Events.InteractionCreate, (interaction) => {
    void handleInteraction(interaction);
  });
}
