// Tratamento central de erros nas interações.
// O usuário vê uma mensagem amigável; detalhes técnicos ficam só no log.
import { DiscordAPIError, MessageFlags, RESTJSONErrorCodes, type Interaction } from "discord.js";
import { isAppError } from "../lib/errors.js";
import { logger } from "../lib/logger.js";
import { audit } from "../modules/audit/audit.service.js";
import { AuditType } from "../modules/audit/audit.types.js";
import { generateErrorId } from "../utils/codes.js";
import { truncate } from "../utils/text.js";
import { wasDeferredAsUpdate, type ViewInteraction } from "./respond.js";
import { noticeCard } from "./ui/common.js";

/** O clique já foi respondido ou expirou (ex.: duas cópias do bot ligadas): não há o que mostrar. */
function isStaleInteraction(error: unknown): boolean {
  return (
    error instanceof DiscordAPIError &&
    (error.code === RESTJSONErrorCodes.UnknownInteraction || error.code === RESTJSONErrorCodes.InteractionHasAlreadyBeenAcknowledged)
  );
}

export async function handleInteractionError(interaction: Interaction, error: unknown): Promise<void> {
  if (isStaleInteraction(error)) {
    logger.warn(
      { user: interaction.user.id },
      "Clique já respondido ou expirado. Se acontecer sempre, confira se o bot não está ligado duas vezes.",
    );
    return;
  }
  let message: string;

  if (isAppError(error)) {
    message = error.userMessage;
    logger.debug({ err: error, user: interaction.user.id }, "Erro esperado na interação.");
  } else {
    const errorId = generateErrorId();
    message = `❌ Algo deu errado. Tente novamente em instantes.\nSe o problema continuar, informe ao suporte o código **${errorId}**.`;
    logger.error(
      { err: error, errorId, user: interaction.user.id, type: interaction.type },
      "Erro inesperado ao processar interação.",
    );
    const where = interaction.isChatInputCommand()
      ? `/${interaction.commandName}`
      : "customId" in interaction
        ? interaction.customId.split(":").slice(0, 2).join(":")
        : "interação";
    const detail = error instanceof Error ? truncate(error.message.replace(/\s+/g, " "), 300) : truncate(String(error), 300);
    void audit({
      type: AuditType.Error,
      actorId: interaction.user.id,
      targetType: "interaction",
      targetId: errorId,
      // O resumo aparece no canal de logs da loja: sem a mensagem crua (consulta, banco...). O detalhe fica
      // nos dados do registro e no log do bot, para o suporte achar pelo código.
      summary: `Erro inesperado (${errorId}) em ${where}.`,
      data: { where, detail },
    });
  }

  if (interaction.isAutocomplete()) {
    if (!interaction.responded) await interaction.respond([]).catch(() => undefined);
    return;
  }
  if (!interaction.isRepliable()) return;

  const components = [noticeCard("error", message)];
  try {
    if (interaction.deferred && !wasDeferredAsUpdate(interaction as ViewInteraction)) {
      // A resposta foi "segurada" com deferReply: substituímos o "pensando..." pelo erro.
      await interaction.editReply({
        content: null,
        embeds: [],
        components,
        files: [],
        attachments: [],
        flags: MessageFlags.IsComponentsV2,
      });
    } else if (interaction.deferred || interaction.replied) {
      await interaction.followUp({ components, flags: MessageFlags.IsComponentsV2 | MessageFlags.Ephemeral });
    } else {
      await interaction.reply({ components, flags: MessageFlags.IsComponentsV2 | MessageFlags.Ephemeral });
    }
  } catch (replyError) {
    logger.warn({ err: replyError }, "Não foi possível avisar o usuário sobre o erro.");
  }
}
