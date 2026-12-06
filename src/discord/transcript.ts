// Histórico de um canal em arquivo de texto (tickets e canais de carrinho).
import { AttachmentBuilder, type GuildTextBasedChannel, type Message } from "discord.js";
import { STORE_TIMEZONE, TICKET_TRANSCRIPT_LIMIT } from "../config/constants.js";

export const timeFormat = new Intl.DateTimeFormat("pt-BR", {
  timeZone: STORE_TIMEZONE,
  day: "2-digit",
  month: "2-digit",
  year: "numeric",
  hour: "2-digit",
  minute: "2-digit",
});

/** Texto de componentes do visual novo (as mensagens do bot não usam mais "content"). */
function componentText(component: unknown): string[] {
  const data = (component as { toJSON?: () => unknown }).toJSON?.() ?? component;
  const found: string[] = [];
  const walk = (node: unknown) => {
    if (!node || typeof node !== "object") return;
    const record = node as Record<string, unknown>;
    if (record.type === 10 && typeof record.content === "string") found.push(record.content);
    for (const value of Object.values(record)) {
      if (Array.isArray(value)) value.forEach(walk);
      else if (value && typeof value === "object") walk(value);
    }
  };
  walk(data);
  return found;
}

/** Ícones próprios viram ":nome:" para o arquivo ficar legível. */
function plainEmojis(content: string): string {
  return content.replace(/<a?:(?:kx_)?(\w+):\d+>/g, ":$1:");
}

function transcriptLine(message: Message): string {
  const parts: string[] = [];
  if (message.content) parts.push(message.content);
  for (const embed of message.embeds) {
    const content = [embed.title, embed.description].filter(Boolean).join(" — ");
    if (content) parts.push(`[embed] ${content}`);
  }
  for (const component of message.components) parts.push(...componentText(component).map((c) => `[bot] ${plainEmojis(c)}`));
  for (const attachment of message.attachments.values()) parts.push(`[anexo] ${attachment.name}: ${attachment.url}`);
  const body = parts.length > 0 ? parts.join("\n    ") : "(mensagem sem texto visível)";
  return `[${timeFormat.format(message.createdAt)}] ${message.author.username}${message.author.bot ? " (bot)" : ""}: ${body}`;
}

/** Junta as mensagens do canal em um arquivo de texto, com um cabeçalho. */
export async function buildChannelTranscript(
  channel: GuildTextBasedChannel,
  header: string[],
  name: string,
): Promise<{ file: AttachmentBuilder; name: string; text: string; messages: number; authorIds: string[] }> {
  const messages: Message[] = [];
  let before: string | undefined;
  while (messages.length < TICKET_TRANSCRIPT_LIMIT) {
    const batch = await channel.messages.fetch({ limit: 100, ...(before ? { before } : {}) });
    if (batch.size === 0) break;
    messages.push(...batch.values());
    before = batch.last()?.id;
    if (batch.size < 100) break;
  }
  messages.sort((a, b) => a.createdTimestamp - b.createdTimestamp);

  const userMessages = messages.filter((m) => !m.author.bot);
  const hiddenContent = userMessages.length > 0 && userMessages.every((m) => !m.content && m.attachments.size === 0);
  const lines = [
    ...header,
    hiddenContent
      ? "AVISO: o texto das mensagens não pôde ser salvo neste histórico (falta uma permissão especial do bot)."
      : null,
    "-".repeat(60),
    ...messages.map(transcriptLine),
  ].filter((line): line is string => line !== null);

  const text = lines.join("\n");
  return {
    file: new AttachmentBuilder(Buffer.from(text, "utf8"), { name }),
    name,
    text,
    messages: userMessages.length,
    authorIds: [...new Set(userMessages.map((m) => m.author.id))],
  };
}
