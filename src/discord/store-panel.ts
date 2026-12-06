// Publica/atualiza o painel fixo da loja no canal configurado.
// O painel se atualiza sozinho quando produtos, estoque ou avaliações mudam.
import { MessageFlags, PermissionFlagsBits, type Client, type GuildTextBasedChannel, type Message } from "discord.js";
import { env } from "../config/env.js";
import { BusinessRuleError } from "../lib/errors.js";
import { logger } from "../lib/logger.js";
import { audit, registerAuditSink } from "../modules/audit/audit.service.js";
import { AuditType } from "../modules/audit/audit.types.js";
import { getSettings, updateSettings } from "../modules/settings/settings.service.js";
import { DISCORD_UNAVAILABLE_MESSAGE, fetchUnlessGone } from "./discord-errors.js";
import { viewPayload } from "./respond.js";
import { homeScreen } from "./screens/shop.screens.js";

const REQUIRED_PERMISSIONS = [
  PermissionFlagsBits.ViewChannel,
  PermissionFlagsBits.SendMessages,
  PermissionFlagsBits.EmbedLinks,
  PermissionFlagsBits.ReadMessageHistory,
];

/**
 * Busca um canal de texto do servidor DA LOJA e confere se o bot pode enviar mensagens nele (um canal de
 * outro servidor em que o bot também esteja nunca serve).
 */
export async function getWritableChannel(client: Client, channelId: string): Promise<GuildTextBasedChannel> {
  const channel = await client.channels.fetch(channelId).catch(() => null);
  if (!channel || channel.isDMBased() || !channel.isTextBased() || channel.guildId !== env.DISCORD_GUILD_ID) {
    throw new BusinessRuleError("Não encontrei esse canal de texto. Verifique a configuração com /config ver.");
  }
  const me = channel.guild.members.me;
  const permissions = me ? channel.permissionsFor(me) : null;
  if (!permissions?.has(REQUIRED_PERMISSIONS)) {
    throw new BusinessRuleError(
      `O bot não tem permissão no canal ${channel.toString()}. Ele precisa de: Ver canal, Enviar mensagens, Inserir links e Ver histórico de mensagens.`,
    );
  }
  return channel;
}

/** true se qualquer pessoa do servidor consegue ver o canal. */
export function isPublicChannel(channel: GuildTextBasedChannel): boolean {
  return channel.permissionsFor(channel.guild.roles.everyone)?.has(PermissionFlagsBits.ViewChannel) ?? false;
}

/** Atualiza a mensagem do painel. Se ela não puder ser editada, publica outra no lugar. */
async function writePanel(message: Message): Promise<void> {
  await message.edit(viewPayload(await homeScreen()));
}

export async function publishStorePanel(client: Client, actorId: string): Promise<{ url: string; created: boolean }> {
  const settings = await getSettings();
  if (!settings.storeChannelId) {
    throw new BusinessRuleError("Configure primeiro o canal da loja com /config canais loja:#canal.");
  }
  const channel = await getWritableChannel(client, settings.storeChannelId);

  if (settings.storePanelMessageId) {
    // Só publica outro se o antigo não existe mais; se o Discord falhou agora, avisa em vez de duplicar.
    const existing = await fetchUnlessGone(channel.messages.fetch(settings.storePanelMessageId)).catch((err: unknown) => {
      logger.warn({ err }, "O Discord não respondeu ao buscar o painel publicado.");
      throw new BusinessRuleError(DISCORD_UNAVAILABLE_MESSAGE);
    });
    if (existing && existing.author.id === client.user?.id) {
      try {
        await writePanel(existing);
        return { url: existing.url, created: false };
      } catch (err) {
        logger.warn({ err }, "Não foi possível editar o painel antigo; publicando um novo.");
        await existing.delete().catch(() => undefined);
      }
    }
  }

  const view = await homeScreen();
  const message = await channel.send({ components: view.components, files: view.files ?? [], flags: MessageFlags.IsComponentsV2 });
  await updateSettings({ storePanelMessageId: message.id }, actorId);
  await audit({
    type: AuditType.StorePanelPublished,
    actorId,
    targetType: "channel",
    targetId: channel.id,
    summary: `Painel da loja publicado em #${channel.name}.`,
  });
  return { url: message.url, created: true };
}

/** Atualiza o painel já publicado (ex.: depois de mudar as mensagens). Não lança erro. */
export async function refreshStorePanel(client: Client): Promise<boolean> {
  try {
    const settings = await getSettings();
    if (!settings.storeChannelId || !settings.storePanelMessageId) return false;
    const channel = await getWritableChannel(client, settings.storeChannelId);
    const message = await channel.messages.fetch(settings.storePanelMessageId).catch(() => null);
    if (!message) return false;
    await writePanel(message);
    return true;
  } catch (err) {
    logger.warn({ err }, "Não foi possível atualizar o painel da loja.");
    return false;
  }
}

/** Eventos que mudam o que aparece no painel (destaques, avaliações, botão de suporte). */
const PANEL_EVENTS = /^(product\.|category\.|stock\.|order\.(paid|recovered|refunded)|review\.)/;
const REFRESH_DELAY_MS = 30_000;

/** Atualiza o painel automaticamente, no máximo uma vez a cada 30 segundos. */
export function registerStorePanelAutoRefresh(client: Client): void {
  let timer: NodeJS.Timeout | null = null;
  registerAuditSink(async (event) => {
    if (!PANEL_EVENTS.test(event.type) || timer) return;
    timer = setTimeout(() => {
      timer = null;
      void refreshStorePanel(client);
    }, REFRESH_DELAY_MS);
    timer.unref();
  });
}
