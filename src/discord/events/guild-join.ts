// Comandos e boas-vindas no servidor da loja: ao ligar, o bot registra os comandos se a lista
// mudou (ex.: depois de uma atualização). Ao ser adicionado ao servidor, registra na hora e manda
// ao dono do servidor uma mensagem com os primeiros passos.
import { Events, MessageFlags, type Client, type Guild } from "discord.js";
import { env } from "../../config/env.js";
import { logger } from "../../lib/logger.js";
import { buildHelpInput } from "../commands/help.command.js";
import { registerGuildCommands } from "../commands/register.js";
import { introView } from "../ui/help.ui.js";

async function syncCommands(client: Client, force: boolean): Promise<void> {
  try {
    const { names, changed } = await registerGuildCommands(client.rest, { force });
    if (changed) logger.info(`📝 ${names.length} comandos registrados no servidor: ${names.map((name) => `/${name}`).join(", ")}`);
  } catch (err) {
    logger.warn({ err }, "Não consegui registrar os comandos. Rode npm run commands:deploy para ver o erro.");
  }
}

async function greetOwner(guild: Guild): Promise<void> {
  try {
    const owner = await guild.fetchOwner();
    const view = introView(guild.name, await buildHelpInput(true));
    await owner.send({ components: view.components, flags: MessageFlags.IsComponentsV2 });
    logger.info(`👋 Primeiros passos enviados ao dono do servidor "${guild.name}".`);
  } catch (err) {
    logger.warn({ err }, "Não consegui mandar os primeiros passos ao dono do servidor (mensagens privadas fechadas?).");
  }
}

export function registerGuildJoin(client: Client): void {
  client.once(Events.ClientReady, (ready) => {
    if (ready.guilds.cache.has(env.DISCORD_GUILD_ID)) void syncCommands(ready, false);
  });
  // Só dispara quando o bot entra num servidor (não quando reconecta).
  client.on(Events.GuildCreate, (guild) => {
    if (guild.id !== env.DISCORD_GUILD_ID) return;
    void syncCommands(guild.client, true).then(() => greetOwner(guild));
  });
}
