// Configurações da loja: o miolo do /config, do formulário de mensagens e da chave PIX, usado pelos
// comandos do Discord e pela fila do painel web. Canal/cargo: ID = trocar, null = remover, undefined =
// não mexer. Cada função confere o que o Discord confere hoje e devolve a mensagem de sucesso.
import { ChannelType, PermissionFlagsBits, type Client } from "discord.js";
import { env } from "../../config/env.js";
import { BusinessRuleError, ValidationError } from "../../lib/errors.js";
import { audit } from "../../modules/audit/audit.service.js";
import { AuditType } from "../../modules/audit/audit.types.js";
import { maskPixKey, type PixKeyType } from "../../modules/payments/pix-key.js";
import type { Settings } from "../../modules/settings/settings.definitions.js";
import { getSettings, updateSettings } from "../../modules/settings/settings.service.js";
import { isHttpsUrl } from "../../utils/text.js";
import { refreshBrandedMessages, syncBrandIcons } from "../branding.js";
import { sendToStaffChannel } from "../notify.js";
import { reservedRoleProblem, sellableRoleProblem } from "../role-grants.js";
import { getWritableChannel, isPublicChannel, refreshStorePanel } from "../store-panel.js";
import { pixKeyChangedView } from "../ui/payment-settings.ui.js";

type Ref = string | null | undefined;

/** Grava e registra no histórico (a mensagem, sem o ✅, vira o resumo). */
export async function saveSettings(changes: Partial<Settings>, actorId: string, message: string): Promise<string> {
  await updateSettings(changes, actorId);
  await audit({
    type: AuditType.SettingsUpdated,
    actorId,
    targetType: "settings",
    targetId: Object.keys(changes).join(","),
    summary: message.replace(/^✅\s*/, ""),
    data: { keys: Object.keys(changes) },
  });
  return message;
}

const storeGuild = (client: Client) => client.guilds.fetch(env.DISCORD_GUILD_ID);

/** Categoria onde o bot cria canais (tickets, carrinhos, pedidos): existe e ele pode gerenciar. */
async function manageableCategory(client: Client, categoryId: string, problem: (name: string) => string): Promise<void> {
  const guild = await storeGuild(client);
  const me = guild.members.me ?? (await guild.members.fetchMe().catch(() => null));
  const resolved = await client.channels.fetch(categoryId).catch(() => null);
  if (!resolved || resolved.type !== ChannelType.GuildCategory || resolved.guildId !== guild.id) throw new ValidationError("Categoria inválida.");
  if (!me || !resolved.permissionsFor(me).has(PermissionFlagsBits.ManageChannels)) throw new BusinessRuleError(problem(resolved.name));
}

/** Canal da loja (onde fica o painel), de logs (privado) e de avaliações. */
export async function setStoreChannels(
  client: Client,
  input: { storeChannelId?: Ref; logChannelId?: Ref; reviewsChannelId?: Ref },
  actorId: string,
): Promise<string> {
  if (input.storeChannelId === undefined && input.logChannelId === undefined && input.reviewsChannelId === undefined) {
    throw new ValidationError("Escolha pelo menos um canal (loja, logs ou avaliações).");
  }
  const current = await getSettings();
  const changes: Partial<Settings> = {};
  if (input.storeChannelId !== undefined) {
    if (input.storeChannelId) await getWritableChannel(client, input.storeChannelId);
    changes.storeChannelId = input.storeChannelId;
    if (current.storeChannelId !== input.storeChannelId) changes.storePanelMessageId = null;
  }
  if (input.logChannelId) {
    const channel = await getWritableChannel(client, input.logChannelId);
    if (isPublicChannel(channel)) {
      throw new BusinessRuleError(
        `O canal ${channel.toString()} está visível para todos. O canal de logs mostra nomes de pagadores e comprovantes: ` +
          "tire a permissão \"Ver canal\" do @everyone e libere só para a equipe. Depois rode o comando de novo.",
      );
    }
  }
  if (input.logChannelId !== undefined) changes.logChannelId = input.logChannelId;
  if (input.reviewsChannelId) await getWritableChannel(client, input.reviewsChannelId);
  if (input.reviewsChannelId !== undefined) changes.reviewsChannelId = input.reviewsChannelId;
  const message = await saveSettings(changes, actorId, "✅ Canais atualizados.");
  if (input.storeChannelId === null) await refreshStorePanel(client);
  return message;
}

/** Categoria dos tickets e fechamento automático dos parados. */
export async function setTicketSettings(
  client: Client,
  input: { ticketCategoryId?: Ref; ticketInactivityHours?: number | null },
  actorId: string,
): Promise<string> {
  const hours = input.ticketInactivityHours ?? null;
  if (input.ticketCategoryId === undefined && hours === null) throw new ValidationError("Informe a categoria e/ou as horas de inatividade.");
  const changes: Partial<Settings> = {};
  if (input.ticketCategoryId) {
    await manageableCategory(client, input.ticketCategoryId, () => "O bot precisa da permissão \"Gerenciar canais\" nessa categoria para criar tickets.");
  }
  if (input.ticketCategoryId !== undefined) changes.ticketCategoryId = input.ticketCategoryId;
  if (hours !== null) changes.ticketInactivityHours = hours;
  const message = await saveSettings(
    changes,
    actorId,
    input.ticketCategoryId
      ? "✅ Tickets configurados. O botão 🎫 Suporte já aparece na loja."
      : input.ticketCategoryId === null
        ? "✅ Tickets desligados: o botão 🎫 Suporte sai da loja."
        : "✅ Fechamento automático atualizado.",
  );
  await refreshStorePanel(client);
  return message;
}

/** Canais de carrinho (null = desligar) e de pedido (null = ficam com os carrinhos). */
export async function setCartChannels(client: Client, input: { cartCategoryId?: Ref; orderCategoryId?: Ref }, actorId: string): Promise<string> {
  if (input.cartCategoryId === null) {
    const changes: Partial<Settings> = { cartCategoryId: null };
    if (input.orderCategoryId) {
      await manageableCategory(client, input.orderCategoryId, (name) => `O bot precisa da permissão "Gerenciar canais" em ${name} para criar os canais.`);
    }
    if (input.orderCategoryId !== undefined) changes.orderCategoryId = input.orderCategoryId;
    return saveSettings(changes, actorId, "✅ Canais de carrinho desligados. As compras voltam a ser em mensagens só para o cliente.");
  }
  if (input.cartCategoryId === undefined && input.orderCategoryId === undefined) {
    throw new ValidationError("Escolha a categoria dos carrinhos e/ou a dos pedidos (ou use desligar:true).");
  }
  const changes: Partial<Settings> = {};
  for (const key of ["cartCategoryId", "orderCategoryId"] as const) {
    const picked = input[key];
    if (picked === undefined) continue;
    if (picked) await manageableCategory(client, picked, (name) => `O bot precisa da permissão "Gerenciar canais" em ${name} para criar os canais.`);
    changes[key] = picked;
  }
  return saveSettings(
    changes,
    actorId,
    "✅ Canais de carrinho ligados. Quando alguém clicar em comprar, o bot cria um canal só pra essa pessoa e a equipe; " +
      "no \"Confirmar e pagar\", o pagamento e a entrega seguem num canal só do pedido.",
  );
}

/** Cargos de administrador, suporte e cliente (o de cliente é dado pelo bot: as regras de cargo vendável valem). */
export async function setStaffRoles(
  client: Client,
  input: { adminRoleId?: Ref; supportRoleId?: Ref; customerRoleId?: Ref },
  actorId: string,
): Promise<string> {
  if (input.adminRoleId === undefined && input.supportRoleId === undefined && input.customerRoleId === undefined) {
    throw new ValidationError("Escolha pelo menos um cargo (admin, suporte ou cliente).");
  }
  const guild = await storeGuild(client);
  const changes: Partial<Settings> = {};
  for (const key of ["adminRoleId", "supportRoleId", "customerRoleId"] as const) {
    const roleId = input[key];
    if (roleId === undefined) continue;
    if (roleId) {
      const role = await guild.roles.fetch(roleId).catch(() => null);
      if (!role) throw new ValidationError("Não encontrei esse cargo.");
      if (key === "customerRoleId") {
        const problem = (await reservedRoleProblem(role.id)) ?? sellableRoleProblem(guild, role);
        if (problem) throw new BusinessRuleError(problem);
      } else {
        if (role.id === guild.id) throw new ValidationError("O cargo @everyone não pode ser usado aqui.");
        if (role.managed) throw new ValidationError("Esse cargo é gerenciado por uma integração/bot e não pode ser usado.");
      }
    }
    changes[key] = roleId;
  }
  return saveSettings(changes, actorId, "✅ Cargos atualizados.");
}

/** Prazos dos pedidos, da conferência dos pagamentos e do lembrete do carrinho (null = não mexer). */
export async function setOrderTimes(
  input: {
    orderExpirationMinutes?: number | null;
    reminderMinutesBefore?: number | null;
    paymentAlertMinutes?: number | null;
    paymentTimeoutHours?: number | null;
    cartReminderHours?: number | null;
  },
  actorId: string,
): Promise<string> {
  if (Object.values(input).every((v) => v === null || v === undefined)) throw new ValidationError("Informe pelo menos um dos tempos.");
  const current = await getSettings();
  const nextExpiration = input.orderExpirationMinutes ?? current.orderExpirationMinutes;
  const nextReminder = input.reminderMinutesBefore ?? current.reminderMinutesBefore;
  if (nextReminder >= nextExpiration) {
    throw new ValidationError(`O aviso (${nextReminder} min) precisa acontecer antes da expiração (${nextExpiration} min).`);
  }
  const changes: Partial<Settings> = { orderExpirationMinutes: nextExpiration, reminderMinutesBefore: nextReminder };
  if (input.paymentAlertMinutes != null) changes.paymentAlertMinutes = input.paymentAlertMinutes;
  if (input.paymentTimeoutHours != null) changes.paymentTimeoutHours = input.paymentTimeoutHours;
  if (input.cartReminderHours != null) changes.cartReminderHours = input.cartReminderHours;
  return saveSettings(changes, actorId, "✅ Tempos dos pedidos atualizados. Valem para os próximos pedidos.");
}

/** Título, descrição, rodapé, cor e imagem da loja. Devolve se o painel publicado foi atualizado. */
export async function setStoreMessages(
  client: Client,
  input: { title: string; description: string; footer: string | null; color: string; imageUrl: string | null },
  actorId: string,
): Promise<{ refreshed: boolean }> {
  const title = input.title.trim();
  const description = input.description.trim();
  let color = input.color.trim();
  const image = (input.imageUrl ?? "").trim();
  if (!color.startsWith("#")) color = `#${color}`;
  if (!/^#[0-9A-Fa-f]{6}$/.test(color)) throw new ValidationError("Cor inválida. Use o formato #RRGGBB, por exemplo #5865F2.");
  if (image && !isHttpsUrl(image)) throw new ValidationError("A imagem precisa ser um link que começa com https://");
  if (!title || !description) throw new ValidationError("Título e descrição são obrigatórios.");

  await updateSettings(
    { storeTitle: title, storeDescription: description, storeFooter: input.footer?.trim() || null, storeColor: color.toUpperCase(), storeImageUrl: image || null },
    actorId,
  );
  const refreshed = await refreshStorePanel(client);
  // Cor nova: redesenha os ícones e atualiza as mensagens fixas em segundo plano.
  void syncBrandIcons(client).then((changed) => (changed ? refreshBrandedMessages(client) : undefined));
  return { refreshed };
}

/**
 * Chave PIX do modo manual (já conferida e normalizada). Se mudou, fica no histórico e a equipe é
 * avisada no canal de logs (só a chave mascarada).
 */
export async function savePixKey(
  client: Client,
  pix: { type: PixKeyType; key: string; name: string; city: string },
  actorId: string,
): Promise<{ changed: boolean }> {
  const before = await getSettings();
  await updateSettings({ pixKey: pix.key, pixKeyType: pix.type, pixMerchantName: pix.name, pixMerchantCity: pix.city }, actorId);
  const changed = before.pixKey !== pix.key || before.pixMerchantName !== pix.name || before.pixMerchantCity !== pix.city;
  if (changed) {
    await audit({
      type: AuditType.PixKeyChanged,
      actorId,
      targetType: "settings",
      targetId: "pixKey",
      summary: `Chave PIX da loja alterada para ${maskPixKey(pix.key)} (${pix.name}, ${pix.city}).`,
    });
    await sendToStaffChannel(client, pixKeyChangedView({ by: actorId, keyHint: maskPixKey(pix.key), name: pix.name, city: pix.city }), { ping: true });
  }
  return { changed };
}
