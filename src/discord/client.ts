import { ApplicationFlagsBitField, Client, GatewayIntentBits, Options, REST, Routes } from "discord.js";
import { env, hasModule } from "../config/env.js";
import { logger } from "../lib/logger.js";

/**
 * Permissões especiais ("Privileged Gateway Intents") ligadas no Developer Portal.
 * Sem elas, o Discord recusa o bot inteiro: por isso conferimos antes de conectar
 * e só pedimos as que estão ligadas.
 */
interface GatewayAccess {
  /** "Server Members Intent": saber quem entra e sai (boas-vindas). */
  members: boolean;
  /** "Message Content Intent": ler as mensagens (anti-spam, históricos completos). */
  messageContent: boolean;
}

let access: GatewayAccess = { members: false, messageContent: false };

export function gatewayAccess(): GatewayAccess {
  return access;
}

export async function detectGatewayAccess(): Promise<GatewayAccess> {
  try {
    const app = (await new REST().setToken(env.DISCORD_TOKEN).get(Routes.currentApplication())) as { flags?: number };
    const flags = new ApplicationFlagsBitField(app.flags ?? 0);
    access = {
      members: flags.any(["GatewayGuildMembers", "GatewayGuildMembersLimited"]),
      messageContent: flags.any(["GatewayMessageContent", "GatewayMessageContentLimited"]),
    };
  } catch (err) {
    logger.warn({ err }, "Não consegui conferir as permissões especiais do bot; seguindo sem elas.");
  }
  return access;
}

export function createDiscordClient(): Client {
  // "Guilds" basta para comandos, botões, canais e cargos. A segurança usa mais:
  // registro de moderação e, se ligadas no Developer Portal, membros e mensagens.
  const intents: GatewayIntentBits[] = [GatewayIntentBits.Guilds];
  if (hasModule("seguranca")) {
    intents.push(GatewayIntentBits.GuildModeration);
    if (access.members) intents.push(GatewayIntentBits.GuildMembers);
    if (access.messageContent) intents.push(GatewayIntentBits.GuildMessages, GatewayIntentBits.MessageContent);
  }
  return new Client({
    intents,
    makeCache: Options.cacheWithLimits({ ...Options.DefaultMakeCacheSettings, MessageManager: 100 }),
    // A Nyx guarda mais tempo: o registro do servidor só mostra o texto de mensagens apagadas/editadas
    // que ainda estão na memória (até 100 por canal).
    sweepers: { ...Options.DefaultSweeperSettings, messages: { interval: 30 * 60, lifetime: (hasModule("seguranca") ? 24 : 2) * 60 * 60 } },
    // Segurança: nenhuma mensagem do bot consegue marcar @everyone, cargos ou pessoas por acidente.
    allowedMentions: { parse: [] },
  });
}
