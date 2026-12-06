// Ajudantes para responder interações de forma consistente.
//
// Regra geral:
//  - Comandos → resposta efêmera (só o usuário vê).
//  - Botão/menu em mensagem efêmera → atualiza a própria mensagem (navegação).
//  - Botão no painel público da loja (ou numa DM) → abre uma nova mensagem efêmera.
//  - Botão no canal de carrinho, clicado pelo dono → atualiza a própria mensagem.
// Todas as telas usam o visual novo do Discord (flag IsComponentsV2).
import {
  MessageFlags,
  type ButtonInteraction,
  type ChatInputCommandInteraction,
  type InteractionEditReplyOptions,
  type ModalSubmitInteraction,
  type StringSelectMenuInteraction,
} from "discord.js";
import { logger } from "../lib/logger.js";
import { cartChannelOwner } from "./cart-channel-cache.js";
import type { View } from "./types.js";

export type ViewInteraction =
  | ChatInputCommandInteraction
  | ButtonInteraction
  | StringSelectMenuInteraction
  | ModalSubmitInteraction;

const deferredAsUpdate = new WeakSet<object>();

function isEphemeralSource(interaction: ViewInteraction): boolean {
  if (interaction.isChatInputCommand()) return false;
  if (interaction.isModalSubmit()) {
    return interaction.isFromMessage() && interaction.message.flags.has(MessageFlags.Ephemeral);
  }
  return interaction.message.flags.has(MessageFlags.Ephemeral);
}

/** Clique do dono numa mensagem do próprio canal de carrinho: a tela muda ali mesmo. */
function isOwnCartChannelMessage(interaction: ViewInteraction): boolean {
  if (interaction.isChatInputCommand()) return false;
  if (interaction.isModalSubmit() && !interaction.isFromMessage()) return false;
  return cartChannelOwner(interaction.channelId) === interaction.user.id;
}

/** Confirma o recebimento rapidamente (o Discord exige resposta em até 3 segundos). */
export async function deferView(interaction: ViewInteraction): Promise<void> {
  if (interaction.deferred || interaction.replied) return;
  if (!interaction.isChatInputCommand() && (isEphemeralSource(interaction) || isOwnCartChannelMessage(interaction))) {
    if (interaction.isModalSubmit()) {
      if (interaction.isFromMessage()) await interaction.deferUpdate();
    } else {
      await interaction.deferUpdate();
    }
    deferredAsUpdate.add(interaction);
    return;
  }
  await interaction.deferReply({ flags: MessageFlags.Ephemeral });
}

export function wasDeferredAsUpdate(interaction: ViewInteraction): boolean {
  return deferredAsUpdate.has(interaction);
}

/**
 * Confirma um botão que vai EDITAR a própria mensagem (ex.: a mensagem da
 * equipe no canal de logs). Se der erro, o aviso aparece à parte, sem apagar a mensagem.
 */
export async function deferAsUpdate(interaction: ButtonInteraction | ModalSubmitInteraction): Promise<void> {
  if (interaction.deferred || interaction.replied) return;
  await interaction.deferUpdate();
  deferredAsUpdate.add(interaction);
}

/**
 * Converte uma tela no formato aceito pelo Discord para EDITAR uma mensagem
 * (troca os arquivos anteriores pelos novos). Conteúdo e embeds vazios
 * permitem converter mensagens antigas para o visual novo.
 */
export function viewPayload(view: View): InteractionEditReplyOptions {
  return {
    content: null,
    embeds: [],
    components: view.components,
    files: view.files ?? [],
    attachments: [],
    flags: MessageFlags.IsComponentsV2,
  };
}

/** Mesma tela, mas mantendo os anexos que a mensagem já tem. */
export function viewPayloadKeepingFiles(view: View): InteractionEditReplyOptions {
  return { content: null, embeds: [], components: view.components, flags: MessageFlags.IsComponentsV2 };
}

/**
 * Edita a mensagem da interação com a tela. Mensagens antigas (do visual
 * anterior) às vezes não aceitam o formato novo: nesse caso, a tela é
 * enviada como uma nova mensagem só para quem clicou.
 */
export async function showView(interaction: ViewInteraction, view: View): Promise<void> {
  try {
    await interaction.editReply(viewPayload(view));
  } catch (err) {
    if (!wasDeferredAsUpdate(interaction)) throw err;
    logger.debug({ err }, "Não foi possível editar a mensagem; enviando uma nova.");
    await interaction.followUp({
      components: view.components,
      files: view.files ?? [],
      flags: MessageFlags.IsComponentsV2 | MessageFlags.Ephemeral,
    });
  }
}

/** Mostra uma tela: confirma, monta a tela (consultando o banco) e exibe. */
export async function openView(interaction: ViewInteraction, build: () => Promise<View>): Promise<void> {
  await deferView(interaction);
  const view = await build();
  await showView(interaction, view);
}

/** Responde direto com uma tela nova e efêmera (sem "defer"), para respostas rápidas. */
export async function replyView(interaction: ViewInteraction, view: View): Promise<void> {
  await interaction.reply({
    components: view.components,
    files: view.files ?? [],
    flags: MessageFlags.IsComponentsV2 | MessageFlags.Ephemeral,
  });
}
