import { ActivityType, Events, type Client } from "discord.js";
import { env, hasModule } from "../../config/env.js";
import { logger } from "../../lib/logger.js";

export function registerReadyEvent(client: Client): void {
  client.once(Events.ClientReady, (ready) => {
    logger.info(`✅ Bot online como ${ready.user.tag}`);
    ready.user.setPresence({
      status: "online",
      activities: [
        hasModule("loja")
          ? { name: "loja", type: ActivityType.Custom, state: "🛒 Compre com /loja · 🎫 /suporte" }
          : { name: "segurança", type: ActivityType.Custom, state: "🛡️ De olho no servidor" },
      ],
    });

    const guild = ready.guilds.cache.get(env.DISCORD_GUILD_ID);
    if (guild) {
      logger.info(`🏠 Conectado ao servidor "${guild.name}".`);
    } else {
      logger.warn(
        "⚠️ O bot não está no servidor definido em DISCORD_GUILD_ID. Convide o bot para o servidor ou confira o ID.",
      );
    }
  });
}
