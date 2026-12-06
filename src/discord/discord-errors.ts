// "Não existe mais" é diferente de "o Discord não respondeu agora".
// Uma busca que falha por instabilidade (erro 500, rede caindo, limite de requisições) NUNCA pode
// fazer o bot esquecer um canal, fechar um ticket ou dar um cargo como tirado: isso deixava canais
// abandonados no servidor e cargos VIP vencidos para sempre. Só vale como apagado quando o Discord
// responde que o canal, a mensagem, o membro, o cargo ou o servidor não existe.
import { type Client, DiscordAPIError, type GuildTextBasedChannel, RESTJSONErrorCodes } from "discord.js";

const GONE = new Set<number>([
  RESTJSONErrorCodes.UnknownChannel,
  RESTJSONErrorCodes.UnknownMessage,
  RESTJSONErrorCodes.UnknownMember,
  RESTJSONErrorCodes.UnknownUser,
  RESTJSONErrorCodes.UnknownRole,
  RESTJSONErrorCodes.UnknownGuild,
]);

/** Mensagem para quem clicou quando o Discord falhou no meio do caminho (nada foi perdido). */
export const DISCORD_UNAVAILABLE_MESSAGE = "⏳ O Discord não respondeu agora. Tente de novo em instantes.";

/** true só quando o Discord respondeu que a coisa não existe (apagada, ou a pessoa saiu do servidor). */
export function isGoneError(err: unknown): boolean {
  return err instanceof DiscordAPIError && GONE.has(Number(err.code));
}

/** Mensagem para quem clicou quando o bot perdeu o acesso a um canal que já é da pessoa. */
export const ACCESS_LOST_MESSAGE = "🔒 Não consigo abrir o seu canal agora. A equipe já foi avisada; tente de novo mais tarde.";

/**
 * true quando o bot não tem acesso/permissão (não passa sozinho, ao contrário de um erro 500):
 * alguém da equipe precisa devolver a permissão.
 */
export function isAccessError(err: unknown): boolean {
  return (
    err instanceof DiscordAPIError &&
    (err.code === RESTJSONErrorCodes.MissingAccess || err.code === RESTJSONErrorCodes.MissingPermissions)
  );
}

/** Busca no Discord: null quando não existe mais; qualquer outra falha continua sendo erro. */
export async function fetchUnlessGone<T>(request: Promise<T>): Promise<T | null> {
  try {
    return await request;
  } catch (err) {
    if (isGoneError(err)) return null;
    throw err;
  }
}

/** Canal de texto do servidor: null quando não existe mais (ou não é de texto); outra falha continua sendo erro. */
export async function fetchGuildTextChannel(client: Client, channelId: string, options: { force?: boolean } = {}): Promise<GuildTextBasedChannel | null> {
  const channel = await fetchUnlessGone(client.channels.fetch(channelId, options));
  return channel && !channel.isDMBased() && channel.isTextBased() ? channel : null;
}
