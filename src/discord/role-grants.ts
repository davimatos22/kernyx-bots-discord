// Cargos vendidos no Discord: dá o cargo depois do pagamento, lembra o cliente
// perto de vencer e tira quando acaba o prazo. O que falhar é tentado de novo.
import { DiscordAPIError, PermissionFlagsBits, RESTJSONErrorCodes, type Client, type Guild, type GuildMember, type Role } from "discord.js";
import { env } from "../config/env.js";
import { prisma } from "../database/client.js";
import { logger } from "../lib/logger.js";
import { audit } from "../modules/audit/audit.service.js";
import { AuditType } from "../modules/audit/audit.types.js";
import {
  listActiveAppliedGrants,
  listExpiredGrants,
  listPendingGrants,
  markGrantApplied,
  markGrantRemoved,
  takeGrantsNeedingReminder,
} from "../modules/roles/role-grant.service.js";
import { getSettings } from "../modules/settings/settings.service.js";
import { fetchUnlessGone } from "./discord-errors.js";
import { sendDm } from "./notify.js";
import { roleExpiredDm, roleReminderDm } from "./ui/payment.ui.js";

/** Permissões que um cargo vendido nunca deve ter (seria vender poder de moderação). */
const DANGEROUS = [
  PermissionFlagsBits.Administrator,
  PermissionFlagsBits.ManageGuild,
  PermissionFlagsBits.ManageRoles,
  PermissionFlagsBits.ManageChannels,
  PermissionFlagsBits.ManageWebhooks,
  PermissionFlagsBits.BanMembers,
  PermissionFlagsBits.KickMembers,
  PermissionFlagsBits.ModerateMembers,
  PermissionFlagsBits.ManageMessages,
  PermissionFlagsBits.MentionEveryone,
  PermissionFlagsBits.ManageNicknames,
  PermissionFlagsBits.ManageGuildExpressions,
  PermissionFlagsBits.ManageEvents,
  PermissionFlagsBits.ManageThreads,
  PermissionFlagsBits.MuteMembers,
  PermissionFlagsBits.MoveMembers,
  PermissionFlagsBits.DeafenMembers,
  PermissionFlagsBits.ViewAuditLog,
];

/**
 * Cargos da equipe e o de verificado: nunca à venda nem em painel de cargos. O de suporte confirma
 * pagamentos e reembolsa (não tem permissão do Discord, por isso a lista acima não pega); o de
 * verificado pularia a verificação.
 */
export async function reservedRoleProblem(roleId: string): Promise<string | null> {
  const { supportRoleId, adminRoleId, verifiedRoleId } = await getSettings();
  if (roleId === supportRoleId || roleId === adminRoleId) {
    return "Esse é um cargo da equipe da loja. Por segurança, ele não pode ser vendido nem dado por botão.";
  }
  if (roleId === verifiedRoleId) return "Esse é o cargo de verificado: dar por venda ou botão pularia a verificação.";
  return null;
}

/** O que impede o bot de vender este cargo (ou null se está tudo certo). */
export function sellableRoleProblem(guild: Guild, role: Role): string | null {
  const me = guild.members.me;
  if (role.id === guild.id) return "O @everyone não pode ser vendido.";
  if (role.managed) return "Esse cargo é de um bot ou integração e não pode ser dado.";
  if (DANGEROUS.some((p) => role.permissions.has(p))) {
    return "Esse cargo tem permissões de moderação ou administração. Por segurança, venda um cargo sem essas permissões.";
  }
  if (!me?.permissions.has(PermissionFlagsBits.ManageRoles)) {
    return "O bot precisa da permissão **Gerenciar cargos** para dar esse cargo.";
  }
  if (me.roles.highest.position <= role.position) {
    return `Arraste o cargo do bot para **acima** de ${role.toString()} (Configurações do servidor → Cargos).`;
  }
  return null;
}

let lastAlert = 0;

/** Avisa a equipe (no máximo uma vez por hora) que um cargo não pôde ser dado ou tirado. */
async function reportProblem(text: string): Promise<void> {
  if (Date.now() - lastAlert < 60 * 60_000) return;
  lastAlert = Date.now();
  await audit({ type: AuditType.Error, actorId: "system", targetType: "role", targetId: "grant", summary: text });
}

function isMissing(err: unknown): boolean {
  return (
    err instanceof DiscordAPIError &&
    (err.code === RESTJSONErrorCodes.UnknownMember || err.code === RESTJSONErrorCodes.UnknownRole || err.code === RESTJSONErrorCodes.UnknownUser)
  );
}

async function productName(productId: string): Promise<string> {
  const product = await prisma.product.findUnique({ where: { id: productId }, select: { name: true } });
  return product?.name ?? "seu cargo";
}

/** Dá os cargos que ainda faltam (logo depois do pagamento e, se falhar, a cada 5 minutos). */
export async function applyPendingRoleGrants(client: Client): Promise<void> {
  const guild = await client.guilds.fetch(env.DISCORD_GUILD_ID).catch(() => null);
  if (!guild) return;
  for (const grant of await listPendingGrants()) {
    const member = await guild.members.fetch(grant.user.discordId).catch(() => null);
    if (!member) continue; // saiu do servidor: ganha o cargo se voltar dentro do prazo
    try {
      await member.roles.add(grant.roleId, "Compra na loja");
      await markGrantApplied(grant.id);
    } catch (err) {
      if (isMissing(err)) {
        await reportProblem(`O cargo <@&${grant.roleId}> vendido na loja não existe mais. Escolha outro no produto (botão Cargo).`);
        continue;
      }
      logger.warn({ err, grantId: grant.id }, "Não consegui dar o cargo comprado.");
      const role = guild.roles.cache.get(grant.roleId);
      await reportProblem(
        `Não consegui dar o cargo ${role?.toString() ?? `<@&${grant.roleId}>`} para <@${grant.user.discordId}>. ` +
          `${role ? (sellableRoleProblem(guild, role) ?? "Confira as permissões do bot.") : ""} O bot tenta de novo a cada 5 minutos.`,
      );
    }
  }
}

/** Lembretes de renovação e cargos vencidos. */
export async function processRoleExpirations(client: Client): Promise<void> {
  for (const grant of await takeGrantsNeedingReminder()) {
    await sendDm(client, grant.user.discordId, roleReminderDm({ productName: await productName(grant.productId), productId: grant.productId, expiresAt: grant.expiresAt! }));
  }

  const guild = await client.guilds.fetch(env.DISCORD_GUILD_ID).catch(() => null);
  if (!guild) return;
  for (const grant of await listExpiredGrants()) {
    // null só se a pessoa saiu do servidor. Se o Discord falhar agora, o cargo fica para a próxima rodada
    // (antes ele era dado como tirado sem tirar, e o VIP vencido continuava com o cargo).
    let member: GuildMember | null;
    try {
      member = await fetchUnlessGone(guild.members.fetch(grant.user.discordId));
    } catch (err) {
      logger.warn({ err, grantId: grant.id }, "O Discord não respondeu ao buscar quem tem o cargo vencido; tento de novo depois.");
      continue;
    }
    try {
      if (member) await member.roles.remove(grant.roleId, "Prazo do cargo comprado acabou");
    } catch (err) {
      if (!isMissing(err)) {
        logger.warn({ err, grantId: grant.id }, "Não consegui tirar o cargo vencido.");
        await reportProblem(`Não consegui tirar o cargo vencido <@&${grant.roleId}> de <@${grant.user.discordId}>. Confira as permissões do bot.`);
        continue;
      }
    }
    if (!(await markGrantRemoved(grant.id))) continue;
    const name = await productName(grant.productId);
    await audit({
      type: AuditType.RoleExpired,
      actorId: "system",
      targetType: "user",
      targetId: grant.user.discordId,
      summary: `Prazo de "${name}" acabou: cargo <@&${grant.roleId}> tirado de <@${grant.user.discordId}>.`,
    });
    if (member) await sendDm(client, grant.user.discordId, roleExpiredDm({ productName: name, productId: grant.productId }));
  }
}

/** Até quantos cargos válidos são conferidos por rodada (a conferência anda em rodízio). */
const REJOIN_BATCH = 100;
let rejoinCursor = 0;

/**
 * Quem saiu do servidor perde os cargos no Discord. Se a pessoa voltou DEPOIS de receber o cargo pago
 * e ele ainda vale, o bot dá de novo. Cargo tirado pela equipe sem a pessoa sair continua tirado.
 * (O Kex não recebe o evento de entrada sem a permissão especial de membros, por isso é uma conferência.)
 */
async function restoreRolesAfterRejoin(client: Client): Promise<void> {
  const guild = await client.guilds.fetch(env.DISCORD_GUILD_ID).catch(() => null);
  if (!guild) return;
  let grants = await listActiveAppliedGrants(new Date(), REJOIN_BATCH, rejoinCursor);
  if (grants.length === 0 && rejoinCursor > 0) {
    rejoinCursor = 0;
    grants = await listActiveAppliedGrants(new Date(), REJOIN_BATCH, 0);
  }
  rejoinCursor += grants.length;
  for (const grant of grants) {
    try {
      const member = await fetchUnlessGone(guild.members.fetch({ user: grant.user.discordId, force: true }));
      if (!member?.joinedTimestamp || !grant.appliedAt || member.joinedTimestamp <= grant.appliedAt.getTime()) continue;
      // Já voltou com o cargo (outro bot ou a equipe devolveu): a volta conta como resolvida, senão um
      // cargo tirado depois pela equipe voltaria sozinho na próxima rodada.
      if (!member.roles.cache.has(grant.roleId)) {
        await member.roles.add(grant.roleId, "Voltou ao servidor com o cargo comprado ainda válido");
      }
      await markGrantApplied(grant.id);
    } catch (err) {
      logger.warn({ err, grantId: grant.id }, "Não consegui conferir o cargo de quem voltou ao servidor; tento de novo depois.");
    }
  }
}

/** Tarefa periódica: dá o que ficou pendente, devolve a quem voltou, lembra e tira os vencidos. */
export async function runRoleGrantJobs(client: Client): Promise<void> {
  await applyPendingRoleGrants(client);
  await restoreRolesAfterRejoin(client);
  await processRoleExpirations(client);
}
