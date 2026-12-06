// Instalação em um clique: cria os canais, categorias e cargos que faltam e
// já deixa tudo configurado. O que já existe (e ainda está no servidor) fica como está.
//   /config instalar     → loja (Kex)
//   /seguranca instalar  → segurança (Nyx)
import {
  ChannelType,
  OverwriteType,
  PermissionFlagsBits,
  type CategoryChannel,
  type Guild,
  type GuildBasedChannel,
  type OverwriteResolvable,
  type TextChannel,
} from "discord.js";
import { BusinessRuleError } from "../lib/errors.js";
import type { Settings } from "../modules/settings/settings.definitions.js";
import { getSettings, updateSettings } from "../modules/settings/settings.service.js";
import { prisma } from "../database/client.js";
import { createCategory } from "../modules/categories/category.service.js";
import { publishVerifyPanel } from "./security.js";
import { publishStorePanel } from "./store-panel.js";
import { DISCORD_UNAVAILABLE_MESSAGE, fetchUnlessGone } from "./discord-errors.js";

const BOT_ALLOW = [
  PermissionFlagsBits.ViewChannel,
  PermissionFlagsBits.SendMessages,
  PermissionFlagsBits.EmbedLinks,
  PermissionFlagsBits.AttachFiles,
  PermissionFlagsBits.ReadMessageHistory,
  PermissionFlagsBits.ManageChannels,
];
const STAFF_ALLOW = [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages, PermissionFlagsBits.ReadMessageHistory];
/** Canais só de leitura: todo mundo vê, só o bot escreve. */
const READ_ONLY_DENY = [
  PermissionFlagsBits.SendMessages,
  PermissionFlagsBits.CreatePublicThreads,
  PermissionFlagsBits.CreatePrivateThreads,
  PermissionFlagsBits.AddReactions,
];

/** Uma linha do resumo: o que foi criado (ou já existia). */
export interface SetupLine {
  created: boolean;
  text: string;
}

function assertCanSetup(guild: Guild): void {
  const me = guild.members.me;
  if (!me?.permissions.has(PermissionFlagsBits.ManageChannels)) {
    throw new BusinessRuleError("Pra instalar, o bot precisa da permissão **Gerenciar canais** (Configurações do servidor → Cargos).");
  }
}

function staffOverwrites(guild: Guild, settings: Settings): OverwriteResolvable[] {
  const list: OverwriteResolvable[] = [
    { id: guild.roles.everyone.id, deny: [PermissionFlagsBits.ViewChannel], type: OverwriteType.Role },
    { id: guild.members.me!.id, allow: BOT_ALLOW, type: OverwriteType.Member },
  ];
  for (const roleId of new Set([settings.adminRoleId, settings.supportRoleId])) {
    if (roleId) list.push({ id: roleId, allow: STAFF_ALLOW, type: OverwriteType.Role });
  }
  return list;
}

function readOnlyOverwrites(guild: Guild): OverwriteResolvable[] {
  return [
    { id: guild.roles.everyone.id, deny: READ_ONLY_DENY, type: OverwriteType.Role },
    { id: guild.members.me!.id, allow: BOT_ALLOW, type: OverwriteType.Member },
  ];
}

/**
 * Canal configurado que ainda existe no servidor. Só vale como "não existe" quando o Discord diz que
 * não existe: se ele falhou agora, a instalação para (senão criaria um segundo canal).
 */
async function existing(guild: Guild, id: string | null): Promise<GuildBasedChannel | null> {
  if (!id) return null;
  return fetchUnlessGone(guild.channels.fetch(id)).catch(() => {
    throw new BusinessRuleError(DISCORD_UNAVAILABLE_MESSAGE);
  });
}

/** Confere os canais configurados antes de criar qualquer coisa (nem o cargo fica pela metade). */
async function checkConfigured(guild: Guild, ids: (string | null)[]): Promise<void> {
  for (const id of ids) await existing(guild, id);
}

async function category(guild: Guild, name: string, overwrites: OverwriteResolvable[]): Promise<CategoryChannel> {
  return guild.channels.create({ name, type: ChannelType.GuildCategory, permissionOverwrites: overwrites, reason: "Instalação do Kernyx" });
}

async function textChannel(
  guild: Guild,
  input: { name: string; parent: CategoryChannel | null; topic: string; overwrites: OverwriteResolvable[] },
): Promise<TextChannel> {
  return guild.channels.create({
    name: input.name,
    type: ChannelType.GuildText,
    parent: input.parent ?? undefined,
    topic: input.topic,
    permissionOverwrites: input.overwrites,
    reason: "Instalação do Kernyx",
  });
}

// ---------------------------------------------------------------------
// Loja (Kex)
// ---------------------------------------------------------------------

export async function setupStore(guild: Guild, actorId: string): Promise<SetupLine[]> {
  assertCanSetup(guild);
  const settings = await getSettings();
  const lines: SetupLine[] = [];
  const changes: Partial<Settings> = {};
  await checkConfigured(guild, [settings.storeChannelId, settings.reviewsChannelId, settings.logChannelId, settings.ticketCategoryId, settings.cartCategoryId, settings.orderCategoryId]);

  // Cargo da equipe de suporte (é marcado nos avisos de pagamento e nos tickets).
  let supportRoleId = settings.supportRoleId && guild.roles.cache.has(settings.supportRoleId) ? settings.supportRoleId : null;
  if (!supportRoleId) {
    const role = await guild.roles.create({ name: "Suporte", reason: "Instalação do Kernyx: equipe da loja" });
    supportRoleId = role.id;
    changes.supportRoleId = role.id;
    lines.push({ created: true, text: `Cargo ${role.toString()} para a equipe (dê ele a quem atende a loja)` });
  }
  const staffSettings = { ...settings, supportRoleId };

  const shop: { category: CategoryChannel | null } = { category: null };
  const shopCategory = async () => (shop.category ??= await category(guild, "🛒 Loja", []));

  if (!(await existing(guild, settings.storeChannelId))) {
    const channel = await textChannel(guild, {
      name: "loja",
      parent: await shopCategory(),
      topic: "Produtos, carrinho e pedidos. Clique em Ver produtos para começar.",
      overwrites: readOnlyOverwrites(guild),
    });
    changes.storeChannelId = channel.id;
    changes.storePanelMessageId = null;
    lines.push({ created: true, text: `Canal da loja ${channel.toString()}` });
  } else {
    lines.push({ created: false, text: `Canal da loja <#${settings.storeChannelId}>` });
  }

  if (!(await existing(guild, settings.reviewsChannelId))) {
    const channel = await textChannel(guild, {
      name: "avaliacoes",
      parent: await shopCategory(),
      topic: "Notas de quem já comprou.",
      overwrites: readOnlyOverwrites(guild),
    });
    changes.reviewsChannelId = channel.id;
    lines.push({ created: true, text: `Canal de avaliações ${channel.toString()}` });
  } else {
    lines.push({ created: false, text: `Canal de avaliações <#${settings.reviewsChannelId}>` });
  }

  if (!(await existing(guild, settings.logChannelId))) {
    const staff = await category(guild, "🔒 Equipe", staffOverwrites(guild, staffSettings));
    const channel = await textChannel(guild, {
      name: "logs-loja",
      parent: staff,
      topic: "Pagamentos para conferir, alertas e registros. Só a equipe vê.",
      overwrites: staffOverwrites(guild, staffSettings),
    });
    changes.logChannelId = channel.id;
    lines.push({ created: true, text: `Canal privado da equipe ${channel.toString()}` });
  } else {
    lines.push({ created: false, text: `Canal da equipe <#${settings.logChannelId}>` });
  }

  for (const [key, name, label] of [
    ["ticketCategoryId", "🎫 Tickets", "Categoria dos tickets"],
    ["cartCategoryId", "🛒 Carrinhos", "Categoria dos canais de compra"],
    ["orderCategoryId", "💳 Pedidos", "Categoria dos canais de pedido (pagamento e entrega)"],
  ] as const) {
    if (await existing(guild, settings[key])) {
      lines.push({ created: false, text: `${label} (já existia)` });
      continue;
    }
    const created = await category(guild, name, staffOverwrites(guild, staffSettings));
    changes[key] = created.id;
    lines.push({ created: true, text: `${label}: ${created.name}` });
  }

  if (Object.keys(changes).length > 0) await updateSettings(changes, actorId);
  // Uma categoria pronta: sem nenhuma, o primeiro produto empacava no "crie uma categoria primeiro".
  if ((await prisma.category.count()) === 0) {
    await createCategory({ name: "Produtos" }, actorId);
    lines.push({ created: true, text: "Categoria **Produtos** para os primeiros produtos (dá para renomear depois)" });
  }
  const panel = await publishStorePanel(guild.client, actorId);
  lines.push({ created: panel.created, text: `Painel da loja ${panel.created ? "publicado" : "atualizado"}: ${panel.url}` });
  return lines;
}

// ---------------------------------------------------------------------
// Segurança (Nyx)
// ---------------------------------------------------------------------

export async function setupSecurity(guild: Guild, actorId: string, options: { hideChannels: boolean }): Promise<SetupLine[]> {
  assertCanSetup(guild);
  const me = guild.members.me!;
  if (!me.permissions.has(PermissionFlagsBits.ManageRoles)) {
    throw new BusinessRuleError("Pra instalar a verificação, a Nyx precisa da permissão **Gerenciar cargos**.");
  }
  const settings = await getSettings();
  const lines: SetupLine[] = [];
  const changes: Partial<Settings> = {};
  await checkConfigured(guild, [settings.verifyChannelId, settings.welcomeChannelId, settings.logChannelId]);

  let verifiedRoleId = settings.verifiedRoleId && guild.roles.cache.has(settings.verifiedRoleId) ? settings.verifiedRoleId : null;
  if (!verifiedRoleId) {
    const role = await guild.roles.create({ name: "Verificado", reason: "Instalação do Kernyx: quem passou pela verificação" });
    verifiedRoleId = role.id;
    changes.verifiedRoleId = role.id;
    lines.push({ created: true, text: `Cargo ${role.toString()} (quem se verifica ganha ele)` });
  } else {
    lines.push({ created: false, text: `Cargo de verificado <@&${verifiedRoleId}>` });
  }

  // Categoria "Entrada" (no topo do servidor), criada só se algum canal dela faltar.
  const entry: { category: CategoryChannel | null } = { category: null };
  const entryCategory = async () => {
    if (entry.category) return entry.category;
    entry.category = await category(guild, "👋 Entrada", []);
    await entry.category.setPosition(0).catch(() => undefined);
    return entry.category;
  };

  if (!(await existing(guild, settings.verifyChannelId))) {
    const channel = await textChannel(guild, {
      name: "verificacao",
      parent: await entryCategory(),
      topic: "Clique em Verificar-me para liberar o servidor.",
      overwrites: [
        ...readOnlyOverwrites(guild),
        // Quem já se verificou não precisa mais ver este canal.
        { id: verifiedRoleId, deny: [PermissionFlagsBits.ViewChannel], type: OverwriteType.Role },
      ],
    });
    changes.verifyChannelId = channel.id;
    changes.verifyPanelMessageId = null;
    lines.push({ created: true, text: `Canal de verificação ${channel.toString()}` });
  } else {
    lines.push({ created: false, text: `Canal de verificação <#${settings.verifyChannelId}>` });
  }

  if (!(await existing(guild, settings.welcomeChannelId))) {
    const channel = await textChannel(guild, {
      name: "boas-vindas",
      parent: await entryCategory(),
      topic: "Quem chega no servidor.",
      overwrites: readOnlyOverwrites(guild),
    });
    changes.welcomeChannelId = channel.id;
    lines.push({ created: true, text: `Canal de boas-vindas ${channel.toString()}` });
  } else {
    const fixed = await showWelcomeToVerified(guild, settings.welcomeChannelId!, verifiedRoleId);
    lines.push({
      created: fixed,
      text: fixed
        ? `Canal de boas-vindas <#${settings.welcomeChannelId}> voltou a aparecer para quem já se verificou`
        : `Canal de boas-vindas <#${settings.welcomeChannelId}>`,
    });
  }

  // Avisos da segurança: usa o canal da equipe, se a Nyx conseguir escrever nele.
  const logs = await existing(guild, settings.logChannelId);
  const logsUsable = logs?.isTextBased() && logs.permissionsFor(me).has([PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages]);
  if (!logsUsable) {
    const overwrites = staffOverwrites(guild, settings);
    const channel = await textChannel(guild, {
      name: "logs-seguranca",
      parent: null,
      topic: "Avisos da Nyx: ataques, contas barradas e problemas. Só a equipe vê.",
      overwrites,
    });
    changes.logChannelId = settings.logChannelId && logs ? settings.logChannelId : channel.id;
    lines.push({
      created: true,
      text: logs
        ? `Canal ${channel.toString()} criado, mas a Nyx não consegue escrever em <#${settings.logChannelId}>: libere ela lá pra receber os avisos no mesmo lugar`
        : `Canal privado de avisos ${channel.toString()}`,
    });
  }

  if (Object.keys(changes).length > 0) await updateSettings(changes, actorId);

  if (options.hideChannels) {
    const current = await getSettings();
    const keep = new Set([current.verifyChannelId, current.welcomeChannelId, entry.category?.id].filter((id): id is string => Boolean(id)));
    const hidden = await hideFromUnverified(guild, verifiedRoleId, keep);
    lines.push({ created: hidden > 0, text: `${hidden} canal(is) e categoria(s) agora só aparecem para quem se verificou` });
  }

  const panel = await publishVerifyPanel(guild.client, actorId);
  lines.push({ created: panel.created, text: `Painel de verificação ${panel.created ? "publicado" : "atualizado"}: ${panel.url}` });
  return lines;
}

/**
 * Só o canal de verificação some para quem se verificou; as boas-vindas ficam para todos.
 * Tira o "não ver" do cargo de verificado do canal de boas-vindas e da categoria dele
 * (um servidor montado à mão pode ter escondido a categoria inteira). Retorna true se mudou algo.
 */
async function showWelcomeToVerified(guild: Guild, channelId: string, verifiedRoleId: string): Promise<boolean> {
  const channel = await guild.channels.fetch(channelId).catch(() => null);
  if (!channel || channel.isThread() || !("permissionOverwrites" in channel)) return false;
  let changed = false;
  for (const target of [channel, channel.parent]) {
    if (!target || !("permissionOverwrites" in target)) continue;
    if (!target.permissionOverwrites.cache.get(verifiedRoleId)?.deny.has(PermissionFlagsBits.ViewChannel)) continue;
    await target.permissionOverwrites.edit(verifiedRoleId, { ViewChannel: null }, { reason: "Boas-vindas visível também para quem já se verificou" });
    changed = true;
  }
  return changed;
}

/**
 * Esconde do @everyone os canais e categorias que hoje aparecem para todos, e
 * libera para o cargo de verificado. Canais privados e os da entrada ficam como estão.
 * Os canais dentro das categorias também mudam, para continuarem iguais à categoria.
 */
async function hideFromUnverified(guild: Guild, verifiedRoleId: string, keep: Set<string>): Promise<number> {
  const everyone = guild.roles.everyone;
  let count = 0;
  for (const channel of guild.channels.cache.values()) {
    if (channel.isThread() || !("permissionOverwrites" in channel)) continue;
    if (keep.has(channel.id) || keep.has(channel.parentId ?? "")) continue;
    if (!channel.permissionsFor(everyone)?.has(PermissionFlagsBits.ViewChannel)) continue;
    const reason = "Instalação do Kernyx: só quem se verificou vê";
    await channel.permissionOverwrites.edit(everyone, { ViewChannel: false }, { reason });
    await channel.permissionOverwrites.edit(verifiedRoleId, { ViewChannel: true }, { reason });
    count++;
  }
  return count;
}
