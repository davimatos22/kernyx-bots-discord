// Mensagens privadas (DM) para clientes e mensagens da equipe no canal de logs.
import { MessageFlags, type Client, type Message, type MessageCreateOptions } from "discord.js";
import { env } from "../config/env.js";
import { logger } from "../lib/logger.js";
import { getSettings } from "../modules/settings/settings.service.js";
import type { View } from "./types.js";
import { linkButton, row, text } from "./ui/v2.js";

function sendPayload(view: View): MessageCreateOptions {
  return { components: view.components, files: view.files ?? [], flags: MessageFlags.IsComponentsV2 };
}

/** Link para o painel da loja (aparece no fim de toda DM). */
async function storeLinkRow() {
  const { storeChannelId, storePanelMessageId } = await getSettings();
  if (!storeChannelId) return null;
  const url = `https://discord.com/channels/${env.DISCORD_GUILD_ID}/${storeChannelId}${storePanelMessageId ? `/${storePanelMessageId}` : ""}`;
  return row(linkButton(url, "Ir para a loja", "🛒"));
}

/** Envia uma DM. Retorna false se não deu (ex.: o cliente fechou as DMs). */
export async function sendDm(client: Client, discordId: string, view: View): Promise<boolean> {
  try {
    const link = await storeLinkRow();
    const user = await client.users.fetch(discordId);
    await user.send(sendPayload(link ? { ...view, components: [...view.components, link] } : view));
    return true;
  } catch (err) {
    logger.warn({ err, discordId }, "Não foi possível enviar mensagem privada ao cliente.");
    return false;
  }
}

/**
 * Envia uma mensagem ao canal de logs da equipe. Com `ping`, marca o cargo de
 * suporte. Retorna a mensagem enviada (ou null se o canal não estiver configurado).
 */
export async function sendToStaffChannel(
  client: Client,
  view: View,
  options: { ping?: boolean } = {},
): Promise<Message | null> {
  const { logChannelId, supportRoleId } = await getSettings();
  if (!logChannelId) return null;
  const channel = await client.channels.fetch(logChannelId).catch(() => null);
  if (!channel?.isSendable()) return null;
  try {
    const ping = options.ping && supportRoleId ? supportRoleId : null;
    const components = ping ? [text(`🔔 <@&${ping}>`), ...view.components] : view.components;
    return await channel.send({
      ...sendPayload({ ...view, components }),
      allowedMentions: ping ? { roles: [ping] } : { parse: [] },
    });
  } catch (err) {
    logger.warn({ err }, "Não foi possível enviar mensagem ao canal da equipe.");
    return null;
  }
}

/** Publica uma mensagem num canal configurado (ex.: avaliações). */
export async function sendToChannel(client: Client, channelId: string, view: View): Promise<Message | null> {
  const channel = await client.channels.fetch(channelId).catch(() => null);
  if (!channel?.isSendable()) return null;
  try {
    return await channel.send({ ...sendPayload(view), allowedMentions: { parse: [] } });
  } catch (err) {
    logger.warn({ err, channelId }, "Não foi possível publicar no canal.");
    return null;
  }
}
