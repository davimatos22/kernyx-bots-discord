// Canais de carrinho: quando a categoria está configurada (/config carrinhos),
// cada cliente ganha um canal privado (só ele e a equipe veem) onde acontece a
// compra inteira: carrinho, cupom, PIX e entrega. O canal é apagado sozinho uma
// hora depois da entrega, ou depois de algumas horas parado sem pedido em andamento.
import {
  ChannelType,
  MessageFlags,
  OverwriteType,
  PermissionFlagsBits,
  SnowflakeUtil,
  type ButtonInteraction,
  type ChatInputCommandInteraction,
  type Client,
  type Guild,
  type GuildTextBasedChannel,
  type ModalSubmitInteraction,
  type OverwriteResolvable,
  type StringSelectMenuInteraction,
} from "discord.js";
import {
  CART_CHANNEL_CLOSE_AFTER_CHECKOUT_MINUTES,
  CART_CHANNEL_CLOSE_AFTER_DELIVERY_MINUTES,
  CART_CHANNEL_IDLE_HOURS,
  TICKET_DELETE_DELAY_SECONDS,
} from "../config/constants.js";
import { env } from "../config/env.js";
import { BusinessRuleError, isAppError } from "../lib/errors.js";
import { logger } from "../lib/logger.js";
import { audit } from "../modules/audit/audit.service.js";
import { AuditType } from "../modules/audit/audit.types.js";
import {
  cancelCartChannelClose,
  findAnyCartChannelByUser,
  findCartChannelByChannel,
  findCartChannelByUser,
  forgetCartChannel,
  hasOpenOrders,
  hasPaidOrderSince,
  listCartChannels,
  markCartChannelClosing,
  saveCartChannel,
  scheduleCartChannelClose,
  touchCartChannel,
  type CartChannel,
} from "../modules/cart-channels/cart-channel.service.js";
import { getSettings } from "../modules/settings/settings.service.js";
import type { DiscordUserRef } from "../modules/users/user.service.js";
import { cartChannelOwner, removeCartChannelOwner, setCartChannelOwner } from "./cart-channel-cache.js";
import { parseCustomId } from "./custom-ids.js";
import { ACCESS_LOST_MESSAGE, DISCORD_UNAVAILABLE_MESSAGE, fetchGuildTextChannel, fetchUnlessGone, isAccessError } from "./discord-errors.js";
import { sendDm, sendToStaffChannel } from "./notify.js";
import { scheduleOrderChannelCloseAfterDelivery, sendToOrderChannel } from "./order-channels.js";
import { isStaff, userRef } from "./permissions.js";
import { deferView, openView, showView, type ViewInteraction } from "./respond.js";
import { BOT_PERMISSIONS, channelUrl, MEMBER_PERMISSIONS, reportDeleteFailure, reportLostAccess, STAFF_PERMISSIONS } from "./tickets.js";
import { buildChannelTranscript, timeFormat } from "./transcript.js";
import type { View } from "./types.js";
import {
  cartChannelClosedLogView,
  cartChannelClosingNowText,
  cartChannelClosingView,
  cartChannelIntro,
  cartChannelRedirectView,
  notCartOwnerView,
} from "./ui/cart-channel.ui.js";
import { text } from "./ui/v2.js";

/** Carrega do banco quais canais são de carrinho (chamado ao ligar o bot). */
export async function loadCartChannels(): Promise<void> {
  for (const row of await listCartChannels()) if (!row.closedAt) setCartChannelOwner(row.channelId, row.discordId);
}

function channelName(username: string): string {
  const clean = username
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 24);
  return `carrinho-${clean || "cliente"}`;
}

/** O canal de texto, ou null se ele não existe mais. Se o Discord só falhou agora, o erro continua (nada é esquecido). */
/** Evita dois canais para a mesma pessoa quando ela clica rápido em dois botões. */
const creating = new Map<string, Promise<{ channel: GuildTextBasedChannel; created: boolean }>>();

/** Canal de carrinho do cliente: o que já existe ou um novo. */
export function ensureCartChannel(
  guild: Guild,
  customer: DiscordUserRef,
): Promise<{ channel: GuildTextBasedChannel; created: boolean }> {
  const pending = creating.get(customer.discordId);
  if (pending !== undefined) return pending;
  const task = findOrCreate(guild, customer).finally(() => creating.delete(customer.discordId));
  creating.set(customer.discordId, task);
  return task;
}

async function findOrCreate(guild: Guild, customer: DiscordUserRef): Promise<{ channel: GuildTextBasedChannel; created: boolean }> {
  const settings = await getSettings();
  if (!settings.cartCategoryId) throw new BusinessRuleError("Os canais de carrinho estão desligados.");

  const existing = await findAnyCartChannelByUser(customer.discordId);
  // O canal anterior estava sendo fechado: termina de apagar antes de abrir outro.
  if (existing?.closedAt) await deleteCartChannel(guild.client, existing.channelId);
  else if (existing) {
    const channel = await fetchGuildTextChannel(guild.client, existing.channelId).catch(async (err: unknown) => {
      logger.warn({ err, channelId: existing.channelId }, "O Discord não respondeu ao buscar o canal de carrinho.");
      if (isAccessError(err)) {
        await reportLostAccess(`o canal de carrinho <#${existing.channelId}>`);
        throw new BusinessRuleError(ACCESS_LOST_MESSAGE);
      }
      throw new BusinessRuleError(DISCORD_UNAVAILABLE_MESSAGE);
    });
    if (channel) {
      // Comprando de novo: o canal não fecha mais sozinho por causa da entrega anterior.
      await cancelCartChannelClose(channel.id);
      await touchCartChannel(channel.id);
      return { channel, created: false };
    }
    await forgetCartChannel(existing.channelId);
    removeCartChannelOwner(existing.channelId);
  }

  const me = guild.members.me;
  if (!me) throw new BusinessRuleError("Não consegui verificar minhas permissões no servidor.");
  const overwrites: OverwriteResolvable[] = [
    { id: guild.roles.everyone.id, deny: [PermissionFlagsBits.ViewChannel], type: OverwriteType.Role },
    { id: customer.discordId, allow: MEMBER_PERMISSIONS, type: OverwriteType.Member },
    { id: me.id, allow: BOT_PERMISSIONS, type: OverwriteType.Member },
  ];
  for (const roleId of new Set([settings.supportRoleId, settings.adminRoleId])) {
    if (roleId) overwrites.push({ id: roleId, allow: STAFF_PERMISSIONS, type: OverwriteType.Role });
  }

  const channel = await guild.channels.create({
    name: channelName(customer.username),
    type: ChannelType.GuildText,
    parent: settings.cartCategoryId,
    topic: `Compra de ${customer.username} · o canal some sozinho depois da entrega`,
    permissionOverwrites: overwrites,
    reason: `Canal de carrinho de ${customer.username}`,
  });
  await saveCartChannel(customer.discordId, channel.id);
  setCartChannelOwner(channel.id, customer.discordId);
  await audit({
    type: AuditType.CartChannelOpened,
    actorId: customer.discordId,
    targetType: "channel",
    targetId: channel.id,
    summary: `Canal de carrinho aberto para ${customer.username}: <#${channel.id}>`,
  });
  return { channel, created: true };
}

let lastSetupAlert = 0;

/** Avisa a equipe (no máximo a cada 10 minutos) que o bot não consegue criar os canais. */
async function reportCreateFailure(err: unknown): Promise<void> {
  logger.warn({ err }, "Não foi possível criar o canal de carrinho; a compra segue em mensagem privada.");
  if (Date.now() - lastSetupAlert < 10 * 60_000) return;
  lastSetupAlert = Date.now();
  await audit({
    type: AuditType.Error,
    actorId: "system",
    targetType: "cart_channel",
    targetId: "create",
    summary:
      "Não consegui criar um canal de carrinho. Confira se o bot tem \"Gerenciar canais\" na categoria (/config carrinhos). " +
      "Enquanto isso, as compras continuam em mensagens só para o cliente.",
  });
}

/**
 * Ação de compra iniciada fora do canal do cliente (painel, anúncio, tela da loja):
 * faz a ação, manda a tela para o canal de carrinho (criando se preciso) e responde
 * com o atalho para lá. Dentro do próprio canal, ou com o recurso desligado,
 * a tela aparece no lugar de sempre.
 */
export async function openInCartChannel(
  i: ViewInteraction,
  action: () => Promise<View>,
  onError: (message: string) => Promise<View>,
): Promise<void> {
  const run = async () => {
    try {
      return await action();
    } catch (err) {
      if (isAppError(err)) return onError(err.userMessage);
      throw err;
    }
  };
  const { cartCategoryId } = await getSettings();
  if (!cartCategoryId || !i.guild || cartChannelOwner(i.channelId) === i.user.id) return openView(i, run);

  await deferView(i);
  let view: View;
  try {
    view = await action();
  } catch (err) {
    if (!isAppError(err)) throw err;
    await showView(i, await onError(err.userMessage)); // o erro aparece onde a pessoa está
    return;
  }

  let target: { channel: GuildTextBasedChannel; created: boolean };
  try {
    target = await ensureCartChannel(i.guild, userRef(i));
  } catch (err) {
    await reportCreateFailure(err);
    await showView(i, view);
    return;
  }

  await target.channel.send({
    components: target.created ? [text(cartChannelIntro(i.user.id)), ...view.components] : view.components,
    files: view.files ?? [],
    flags: MessageFlags.IsComponentsV2,
    allowedMentions: { users: [i.user.id] },
  });
  await showView(i, cartChannelRedirectView(target.channel.id, channelUrl(target.channel.id), target.created));
}

/** Manda uma mensagem no canal de carrinho do cliente (se ele tiver um). */
async function sendToCartChannel(
  client: Client,
  discordId: string,
  view: View,
  options: { ping?: boolean } = {},
): Promise<boolean> {
  const row = await findCartChannelByUser(discordId);
  if (!row) return false;
  const channel = await fetchGuildTextChannel(client, row.channelId).catch(() => null);
  if (!channel) return false;
  try {
    await channel.send({
      components: options.ping ? [text(`🔔 <@${discordId}>`), ...view.components] : view.components,
      files: view.files ?? [],
      flags: MessageFlags.IsComponentsV2,
      allowedMentions: { users: options.ping ? [discordId] : [] },
    });
    return true;
  } catch (err) {
    logger.warn({ err, channelId: row.channelId }, "Não foi possível mandar mensagem no canal de carrinho.");
    return false;
  }
}

/**
 * Avisos de pedido: vão por mensagem privada e também para o canal do pedido (ou, se o pedido não tiver
 * um, para o canal de carrinho). Retorna true se o cliente recebeu por pelo menos um dos dois.
 */
export async function notifyCustomer(client: Client, discordId: string, view: View, orderId?: string): Promise<boolean> {
  const toChannel = async () =>
    (orderId ? await sendToOrderChannel(client, orderId, view, { ping: true }) : false) ||
    (await sendToCartChannel(client, discordId, view, { ping: true }));
  const [dm, channel] = await Promise.all([sendDm(client, discordId, view), toChannel()]);
  return dm || channel;
}

/**
 * Pedido entregue: o canal do pedido (ou, sem ele, o de carrinho) fecha sozinho daqui a uma hora. O de
 * carrinho só se não houver outro pedido em andamento que dependa dele.
 */
export async function scheduleCloseAfterDelivery(client: Client, discordId: string, orderId?: string): Promise<void> {
  try {
    if (orderId && (await scheduleOrderChannelCloseAfterDelivery(client, orderId))) return;
    const row = await findCartChannelByUser(discordId);
    // Sem canal, ou fechamento já marcado (ex.: a equipe reenviou a entrega).
    if (!row || row.closeAt || (await hasOpenOrders(discordId))) return;
    const at = new Date(Date.now() + CART_CHANNEL_CLOSE_AFTER_DELIVERY_MINUTES * 60_000);
    if (!(await scheduleCartChannelClose(discordId, at))) return;
    const { ticketCategoryId } = await getSettings();
    await sendToCartChannel(client, discordId, cartChannelClosingView(at, Boolean(ticketCategoryId)));
  } catch (err) {
    logger.warn({ err, discordId }, "Não foi possível marcar o fechamento do canal de carrinho.");
  }
}

/**
 * Depois do "Confirmar e pagar" com o pedido no canal próprio: o carrinho ficou vazio e o canal de
 * carrinho fecha sozinho em alguns minutos (voltar a comprar nele cancela o fechamento).
 */
export async function scheduleCartCloseAfterCheckout(discordId: string): Promise<void> {
  try {
    const row = await findCartChannelByUser(discordId);
    if (!row || row.closeAt) return;
    await scheduleCartChannelClose(discordId, new Date(Date.now() + CART_CHANNEL_CLOSE_AFTER_CHECKOUT_MINUTES * 60_000));
  } catch (err) {
    logger.warn({ err, discordId }, "Não foi possível marcar o fechamento do canal de carrinho depois do pedido.");
  }
}

/** Fecha o canal: salva a conversa no canal de logs e apaga o canal alguns segundos depois. */
async function closeCartChannel(client: Client, row: CartChannel, actorId: string, reason: string): Promise<void> {
  // Marca primeiro: evita fechar duas vezes se o job e um clique coincidirem.
  if (!(await markCartChannelClosing(row.channelId))) return;
  removeCartChannelOwner(row.channelId);

  let channel: GuildTextBasedChannel | null;
  try {
    channel = await fetchGuildTextChannel(client, row.channelId);
  } catch (err) {
    // O registro já está marcado como fechando: a conferência periódica apaga o canal depois.
    logger.warn({ err, channelId: row.channelId }, "O Discord não respondeu ao fechar o canal de carrinho; tento de novo depois.");
    return;
  }
  if (!channel) {
    await forgetCartChannel(row.channelId);
    return;
  }
  await finishCartChannelClose(client, channel, { discordId: row.discordId, openedAt: row.createdAt }, actorId, reason);
}

/** Salva a conversa no canal de logs, avisa no canal e apaga o canal alguns segundos depois. */
async function finishCartChannelClose(
  client: Client,
  channel: GuildTextBasedChannel,
  info: { discordId: string; openedAt: Date },
  actorId: string,
  reason: string,
): Promise<void> {
  const user = await client.users.fetch(info.discordId).catch(() => null);
  const username = user?.username ?? info.discordId;

  let transcript: Awaited<ReturnType<typeof buildChannelTranscript>> | null = null;
  try {
    transcript = await buildChannelTranscript(
      channel,
      [`Canal de carrinho de ${username} (${info.discordId})`, `Aberto em: ${timeFormat.format(info.openedAt)}`, `Fechado: ${reason}`],
      `${channel.name}.txt`,
    );
  } catch (err) {
    logger.warn({ err }, "Não foi possível montar o histórico do canal de carrinho.");
  }

  const log = cartChannelClosedLogView({
    discordId: info.discordId,
    username,
    reason,
    openedAt: info.openedAt,
    messages: transcript?.messages ?? 0,
    transcriptName: transcript?.name,
  });
  await sendToStaffChannel(client, { ...log, files: transcript ? [transcript.file] : [] });
  await audit({
    type: AuditType.CartChannelClosed,
    actorId,
    targetType: "channel",
    targetId: channel.id,
    summary: `Canal de carrinho de ${username} fechado (${reason}).`,
  });

  await channel
    .send({
      components: [
        text(
          cartChannelClosingNowText(TICKET_DELETE_DELAY_SECONDS, {
            closedBy: actorId,
            purchased: await hasPaidOrderSince(info.discordId, info.openedAt).catch(() => false),
          }),
        ),
      ],
      flags: MessageFlags.IsComponentsV2,
      allowedMentions: { parse: [] },
    })
    .catch(() => undefined);
  // Se o bot reiniciar antes, checkCartChannels termina de apagar.
  setTimeout(() => void deleteCartChannel(client, channel.id), TICKET_DELETE_DELAY_SECONDS * 1000).unref();
}

/** Canais sem registro que já estão sendo fechados (não há registro no banco para marcar). */
const closingOrphans = new Set<string>();

/**
 * Canal de carrinho que ficou sem registro no banco (sobrou de uma falha antiga): sem o registro, o
 * bot não sabia de quem era, o botão "Fechar agora" não fazia nada e a conferência periódica nunca o
 * via. Reconhece pelo lugar (categoria de carrinhos), pelo nome e pelas permissões: o cliente é quem
 * tem acesso próprio ao canal, fora o bot. null = não é um canal de carrinho sem registro.
 */
async function orphanCartChannel(client: Client, channelId: string): Promise<{ channel: GuildTextBasedChannel; ownerIds: string[] } | null> {
  const { cartCategoryId } = await getSettings();
  if (!cartCategoryId || closingOrphans.has(channelId)) return null;
  const channel = await fetchGuildTextChannel(client, channelId, { force: true });
  if (!channel || channel.isDMBased() || channel.isThread() || channel.parentId !== cartCategoryId || !channel.name.startsWith("carrinho-")) return null;
  if (await findCartChannelByChannel(channelId)) return null;
  const ownerIds = channel.permissionOverwrites.cache
    .filter((o) => o.type === OverwriteType.Member && o.id !== client.user?.id)
    .map((o) => o.id);
  return { channel, ownerIds };
}

async function closeOrphanCartChannel(
  client: Client,
  orphan: { channel: GuildTextBasedChannel; ownerIds: string[] },
  actorId: string,
  reason: string,
): Promise<void> {
  if (closingOrphans.has(orphan.channel.id)) return;
  closingOrphans.add(orphan.channel.id);
  setTimeout(() => closingOrphans.delete(orphan.channel.id), 10 * 60_000).unref();
  const openedAt = new Date(orphan.channel.createdTimestamp ?? Date.now());
  await finishCartChannelClose(client, orphan.channel, { discordId: orphan.ownerIds[0] ?? "desconhecido", openedAt }, actorId, reason);
}

/** Apaga o canal (já fechado) e esquece o registro. Retorna false se o Discord não deixou. */
async function deleteCartChannel(client: Client, channelId: string): Promise<boolean> {
  try {
    const channel = await fetchUnlessGone(client.channels.fetch(channelId));
    if (channel && !channel.isDMBased()) await channel.delete("Canal de carrinho fechado");
    await forgetCartChannel(channelId);
    return true;
  } catch (err) {
    await reportDeleteFailure(err, `o canal de carrinho <#${channelId}>`);
    return false;
  }
}

/** Tarefa periódica: fecha canais com fechamento vencido ou parados sem pedido em andamento. */
export async function checkCartChannels(client: Client): Promise<void> {
  const now = Date.now();
  for (const row of await listCartChannels()) {
    try {
      // Fechamento que não terminou (ex.: o bot reiniciou antes de apagar o canal).
      if (row.closedAt) {
        if (now - row.closedAt.getTime() >= TICKET_DELETE_DELAY_SECONDS * 1000) await deleteCartChannel(client, row.channelId);
        continue;
      }
      // "force" busca na API: o cache não sabe da última mensagem sem intents extras.
      // Se o Discord falhar agora, o erro cai no catch abaixo e o canal é conferido na próxima rodada.
      const channel = await fetchGuildTextChannel(client, row.channelId, { force: true });
      if (!channel) {
        await forgetCartChannel(row.channelId);
        removeCartChannelOwner(row.channelId);
        continue;
      }
      if (await hasOpenOrders(row.discordId)) continue;

      const lastMessage = channel.lastMessageId ? SnowflakeUtil.timestampFrom(channel.lastMessageId) : 0;
      const lastActivity = Math.max(row.lastActivityAt.getTime(), lastMessage);
      if (row.closeAt && row.closeAt.getTime() <= now) {
        await closeCartChannel(client, row, "system", "fechamento marcado (pedido entregue ou seguiu para o canal do pedido)");
      } else if (!row.closeAt && now - lastActivity >= CART_CHANNEL_IDLE_HOURS * 3_600_000) {
        await closeCartChannel(client, row, "system", `sem uso por ${CART_CHANNEL_IDLE_HOURS}h`);
      }
    } catch (err) {
      logger.warn({ err, channelId: row.channelId }, "Falha ao conferir o canal de carrinho.");
    }
  }
  await checkOrphanCartChannels(client, now);
}

/** Canais na categoria de carrinhos que ficaram sem registro: fecham depois do mesmo tempo sem uso. */
async function checkOrphanCartChannels(client: Client, now: number): Promise<void> {
  const { cartCategoryId } = await getSettings();
  const guild = client.guilds.cache.get(env.DISCORD_GUILD_ID);
  if (!cartCategoryId || !guild) return;
  const known = new Set((await listCartChannels()).map((row) => row.channelId));
  const candidates = guild.channels.cache.filter(
    (c) => c.parentId === cartCategoryId && c.type === ChannelType.GuildText && c.name.startsWith("carrinho-") && !known.has(c.id),
  );
  for (const candidate of candidates.values()) {
    try {
      const orphan = await orphanCartChannel(client, candidate.id);
      if (!orphan) continue;
      const lastMessage = orphan.channel.lastMessageId ? SnowflakeUtil.timestampFrom(orphan.channel.lastMessageId) : 0;
      const lastActivity = Math.max(orphan.channel.createdTimestamp ?? now, lastMessage);
      if (now - lastActivity < CART_CHANNEL_IDLE_HOURS * 3_600_000) continue;
      await closeOrphanCartChannel(client, orphan, "system", `sem registro e sem uso por ${CART_CHANNEL_IDLE_HOURS}h`);
    } catch (err) {
      logger.warn({ err, channelId: candidate.id }, "Falha ao conferir o canal de carrinho sem registro.");
    }
  }
}

/** Canal apagado à mão: esquece o registro. */
export async function onCartChannelDeleted(channelId: string): Promise<void> {
  removeCartChannelOwner(channelId);
  await forgetCartChannel(channelId);
}

/**
 * Antes de cada clique num canal de carrinho: só o dono usa os botões de compra
 * (a equipe veria o próprio carrinho). Retorna false quando o clique foi barrado.
 */
export async function guardCartChannelInteraction(
  i: ButtonInteraction | StringSelectMenuInteraction | ModalSubmitInteraction,
): Promise<boolean> {
  const owner = cartChannelOwner(i.channelId);
  if (!owner || !i.channelId) return true;
  const area = parseCustomId(i.customId).key.split(":")[0];
  const shopping = area === "shop" || area === "cart";
  if (owner !== i.user.id) {
    if (!shopping) return true;
    await i.reply({ components: notCartOwnerView().components, flags: MessageFlags.IsComponentsV2 | MessageFlags.Ephemeral });
    return false;
  }
  await touchCartChannel(i.channelId);
  if (shopping) await cancelCartChannelClose(i.channelId);
  return true;
}

/**
 * Fecha o canal de carrinho onde a pessoa está (botão "Fechar agora" ou /fechar): só o cliente do canal
 * ou a equipe. false = este canal não é um canal de carrinho (nem um que ficou sem registro).
 */
export async function closeCartChannelHere(i: ButtonInteraction | ChatInputCommandInteraction): Promise<boolean> {
  const channelId = i.channelId;
  if (!channelId || !i.inGuild()) return false;
  const reply = (components: View["components"]) =>
    i.reply({ components, flags: MessageFlags.IsComponentsV2 | MessageFlags.Ephemeral }).then(() => undefined);

  let owner = cartChannelOwner(channelId);
  let orphan: Awaited<ReturnType<typeof orphanCartChannel>> = null;
  if (!owner) {
    const row = await findCartChannelByChannel(channelId);
    if (row?.closedAt) {
      await reply([text("Esse canal já está fechando.")]);
      return true;
    }
    if (row) owner = row.discordId;
    else orphan = await orphanCartChannel(i.client, channelId);
    if (!owner && !orphan) return false;
  }

  const isOwner = owner ? owner === i.user.id : Boolean(orphan?.ownerIds.includes(i.user.id));
  if (!isOwner && !(await isStaff(i))) {
    await reply(notCartOwnerView().components);
    return true;
  }
  if (i.isButton()) await i.deferUpdate();
  else await reply([text("🔒 Fechando este canal de carrinho. A conversa fica salva para a equipe.")]);
  const reason = isOwner ? "fechado pelo cliente" : `fechado por ${i.user.username}`;
  if (orphan) {
    await closeOrphanCartChannel(i.client, orphan, i.user.id, reason);
  } else if (owner) {
    const row = await findCartChannelByUser(owner);
    if (row) await closeCartChannel(i.client, row, i.user.id, reason);
  }
  return true;
}

/** Botão "Fechar agora" (cliente ou equipe). */
export async function handleCartChannelClose(i: ButtonInteraction): Promise<void> {
  if (await closeCartChannelHere(i)) return;
  await i.reply({ components: [text("Esse canal já está fechando.")], flags: MessageFlags.IsComponentsV2 | MessageFlags.Ephemeral });
}
