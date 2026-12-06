// O bot só trabalha no servidor configurado (DISCORD_GUILD_ID). Se alguém
// conseguir adicioná-lo em outro servidor, ele sai na hora e avisa no terminal.
import { Events, type Client, type Guild } from "discord.js";
import { env } from "../../config/env.js";
import { logger } from "../../lib/logger.js";

async function leaveIfForeign(guild: Guild): Promise<void> {
  if (guild.id === env.DISCORD_GUILD_ID) return;
  // Segurança contra configuração errada: se o bot nem está no servidor configurado,
  // provavelmente o DISCORD_GUILD_ID está errado. Aí ele não sai de nada.
  if (!guild.client.guilds.cache.has(env.DISCORD_GUILD_ID)) {
    logger.warn(`O bot está em "${guild.name}", mas não no servidor do DISCORD_GUILD_ID. Confira o .env; não vou sair de nenhum servidor.`);
    return;
  }
  logger.warn(`🚪 Adicionado ao servidor "${guild.name}" (${guild.id}), que não é o configurado. Saindo.`);
  await guild.leave().catch((err: unknown) => logger.warn({ err }, "Não consegui sair do servidor não autorizado."));
}

export function registerGuildGuard(client: Client): void {
  // Servidores em que ele já estava antes de ligar.
  client.once(Events.ClientReady, (ready) => {
    for (const guild of ready.guilds.cache.values()) void leaveIfForeign(guild);
  });
  // Servidores novos.
  client.on(Events.GuildCreate, (guild) => void leaveIfForeign(guild));
}
