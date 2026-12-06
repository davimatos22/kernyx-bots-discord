// Boas-vindas da Nyx: recebe quem entra (com imagem), avisa quem sai e
// anuncia no canal geral quem terminou a verificação.
// Precisa da "Server Members Intent" ligada no Developer Portal.
import { AttachmentBuilder, Events, MessageFlags, type Client, type GuildMember, type PartialGuildMember } from "discord.js";
import { logger } from "../lib/logger.js";
import { renderWelcomePng } from "../modules/branding/render.js";
import { getSettings } from "../modules/settings/settings.service.js";
import { isLicensed } from "../modules/licenses/license-guard.js";
import { gatewayAccess } from "./client.js";
import { sendToChannel } from "./notify.js";
import type { View } from "./types.js";
import { goodbyeView, welcomeVerifiedView, welcomeView } from "./ui/security.ui.js";
import { hexToColor } from "./ui/theme.js";

const IMAGE = "boas-vindas.png";

/** Foto de perfil em PNG (ou null se o Discord demorar ou falhar: aí vai a inicial do nome). */
async function avatarPng(member: GuildMember): Promise<Buffer | null> {
  try {
    const url = member.displayAvatarURL({ extension: "png", size: 256, forceStatic: true });
    const response = await fetch(url, { signal: AbortSignal.timeout(5000) });
    return response.ok ? Buffer.from(await response.arrayBuffer()) : null;
  } catch {
    return null;
  }
}

/** Monta a mensagem de boas-vindas de um membro. */
async function welcomeScreen(member: GuildMember): Promise<View> {
  const settings = await getSettings();
  const png = renderWelcomePng({
    avatarPng: await avatarPng(member),
    name: member.displayName,
    subtitle: `Membro nº ${member.guild.memberCount} · ${member.guild.name}`,
    accent: settings.storeColor,
  });
  const view = welcomeView({
    memberId: member.id,
    imageName: IMAGE,
    verifyChannelId: settings.verifyChannelId,
    message: settings.welcomeMessage,
    color: hexToColor(settings.storeColor),
  });
  return { ...view, files: [new AttachmentBuilder(png, { name: IMAGE })] };
}

/** Manda as boas-vindas no canal configurado. Retorna false se não deu. */
export async function sendWelcome(member: GuildMember): Promise<boolean> {
  const { welcomeChannelId } = await getSettings();
  if (!welcomeChannelId || member.user.bot || !(await isLicensed("nyx"))) return false;
  const channel = await member.client.channels.fetch(welcomeChannelId).catch(() => null);
  if (!channel?.isSendable()) return false;
  const view = await welcomeScreen(member);
  await channel.send({
    components: view.components,
    files: view.files ?? [],
    flags: MessageFlags.IsComponentsV2,
    allowedMentions: { users: [member.id] },
  });
  return true;
}

/** Depois da verificação: "fulano chegou" no canal geral. */
export async function announceVerified(member: GuildMember): Promise<void> {
  const settings = await getSettings();
  if (!settings.welcomeGeneralChannelId || !(await isLicensed("nyx"))) return;
  const channel = await member.client.channels.fetch(settings.welcomeGeneralChannelId).catch(() => null);
  if (!channel?.isSendable()) return;
  const view = welcomeVerifiedView(member.id, hexToColor(settings.storeColor));
  await channel
    .send({ components: view.components, flags: MessageFlags.IsComponentsV2, allowedMentions: { users: [member.id] } })
    .catch((err: unknown) => logger.warn({ err }, "Não consegui anunciar o membro verificado."));
}

async function sendGoodbye(member: GuildMember | PartialGuildMember): Promise<void> {
  const { welcomeChannelId, welcomeLeave } = await getSettings();
  if (!welcomeChannelId || !welcomeLeave || member.user?.bot || !(await isLicensed("nyx"))) return;
  await sendToChannel(member.client, welcomeChannelId, goodbyeView(member.user?.username ?? "Alguém"));
}

export function registerWelcomeEvents(client: Client): void {
  if (!gatewayAccess().members) return;
  client.on(Events.GuildMemberAdd, (member) => {
    sendWelcome(member).catch((err: unknown) => logger.warn({ err }, "Não consegui mandar as boas-vindas."));
  });
  client.on(Events.GuildMemberRemove, (member) => {
    sendGoodbye(member).catch((err: unknown) => logger.warn({ err }, "Não consegui avisar a saída do membro."));
  });
}
