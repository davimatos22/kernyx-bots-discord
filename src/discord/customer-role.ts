// Cargo de cliente: quem recebe a primeira entrega ganha o cargo configurado
// (/config cargos cliente:@Cliente). Bom para liberar um canal só de clientes.
import type { Client } from "discord.js";
import { env } from "../config/env.js";
import { logger } from "../lib/logger.js";
import { audit } from "../modules/audit/audit.service.js";
import { AuditType } from "../modules/audit/audit.types.js";
import { getSettings } from "../modules/settings/settings.service.js";
import { sellableRoleProblem } from "./role-grants.js";

let lastAlert = 0;

export async function grantCustomerRole(client: Client, discordId: string): Promise<void> {
  const { customerRoleId } = await getSettings();
  if (!customerRoleId) return;
  const guild = await client.guilds.fetch(env.DISCORD_GUILD_ID).catch(() => null);
  const member = await guild?.members.fetch(discordId).catch(() => null);
  if (!guild || !member || member.roles.cache.has(customerRoleId)) return;
  try {
    await member.roles.add(customerRoleId, "Primeira compra na loja");
  } catch (err) {
    logger.warn({ err }, "Não consegui dar o cargo de cliente.");
    if (Date.now() - lastAlert < 60 * 60_000) return;
    lastAlert = Date.now();
    const role = guild.roles.cache.get(customerRoleId);
    const hint = role ? (sellableRoleProblem(guild, role) ?? "Confira as permissões do bot.") : "O cargo não existe mais (/config cargos cliente:).";
    await audit({
      type: AuditType.Error,
      actorId: "system",
      targetType: "role",
      targetId: customerRoleId,
      summary: `Não consegui dar o cargo de cliente <@&${customerRoleId}>. ${hint}`,
    });
  }
}
