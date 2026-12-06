// Controle de permissões. A verificação acontece SEMPRE no servidor,
// mesmo que o comando esteja escondido para quem não tem permissão.
import { PermissionFlagsBits, type Interaction } from "discord.js";
import { PermissionError } from "../lib/errors.js";
import { getSettings } from "../modules/settings/settings.service.js";

function memberHasRole(interaction: Interaction, roleId: string): boolean {
  const member = interaction.member;
  if (!member) return false;
  const roles = member.roles;
  return Array.isArray(roles) ? roles.includes(roleId) : roles.cache.has(roleId);
}

/** Administrador: permissão "Administrador" no servidor ou o cargo de admin configurado. */
export async function isAdmin(interaction: Interaction): Promise<boolean> {
  if (!interaction.inGuild()) return false;
  if (interaction.memberPermissions?.has(PermissionFlagsBits.Administrator)) return true;
  const { adminRoleId } = await getSettings();
  return adminRoleId !== null && memberHasRole(interaction, adminRoleId);
}

/** Equipe: administradores ou o cargo de suporte configurado. */
export async function isStaff(interaction: Interaction): Promise<boolean> {
  if (await isAdmin(interaction)) return true;
  const { supportRoleId } = await getSettings();
  return supportRoleId !== null && memberHasRole(interaction, supportRoleId);
}

export async function requireAdmin(interaction: Interaction): Promise<void> {
  if (!(await isAdmin(interaction))) {
    throw new PermissionError("🔒 Apenas administradores da loja podem usar isso.");
  }
}

export async function requireStaff(interaction: Interaction): Promise<void> {
  if (!(await isStaff(interaction))) {
    throw new PermissionError("🔒 Apenas a equipe da loja pode usar isso.");
  }
}

/** Atalho para identificar o usuário da interação nos serviços. */
export function userRef(interaction: Interaction): { discordId: string; username: string } {
  return { discordId: interaction.user.id, username: interaction.user.username };
}
