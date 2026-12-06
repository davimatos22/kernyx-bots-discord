// Registro do servidor: uma linha curta por acontecimento, no canal escolhido.
import { discordTime, truncate } from "../../utils/text.js";
import type { View } from "../types.js";
import { card, text } from "./v2.js";

const LogColors = {
  delete: 0xed4245,
  edit: 0xfee75c,
  join: 0x3ecf8e,
  leave: 0x949ba4,
  role: 0x5865f2,
  ban: 0xed4245,
} as const;

/** Trecho de mensagem dentro de bloco de citação (sem quebrar a formatação). */
function quote(content: string): string {
  return content ? `>>> ${truncate(content.replace(/```/g, "'''"), 900)}` : "-# (sem texto)";
}

function logLineView(color: number, title: string, lines: (string | null | false | undefined)[]): View {
  return {
    components: [card(color, [text([`**${title}**`, ...lines.filter(Boolean)].join("\n"))])],
  };
}

export function messageDeletedLog(input: { authorId: string; channelId: string; content: string; attachments: string[]; sentAt: Date }): View {
  return logLineView(LogColors.delete, "🗑️ Mensagem apagada", [
    `<@${input.authorId}> em <#${input.channelId}> · enviada ${discordTime(input.sentAt, "R")}`,
    quote(input.content),
    input.attachments.length > 0 && `📎 ${truncate(input.attachments.join(", "), 300)}`,
  ]);
}

export function messageEditedLog(input: { authorId: string; channelId: string; url: string; before: string; after: string }): View {
  return logLineView(LogColors.edit, "✏️ Mensagem editada", [
    `<@${input.authorId}> em <#${input.channelId}> · [ir para a mensagem](${input.url})`,
    `**Antes**\n${quote(input.before)}`,
    `**Depois**\n${quote(input.after)}`,
  ]);
}

export function memberJoinedLog(input: { userId: string; username: string; createdAt: Date; memberCount: number }): View {
  const days = Math.floor((Date.now() - input.createdAt.getTime()) / 86_400_000);
  return logLineView(LogColors.join, "📥 Entrou", [
    `<@${input.userId}> (${input.username}) · membro nº ${input.memberCount}`,
    `Conta criada ${discordTime(input.createdAt, "R")}${days < 7 ? " · ⚠️ conta nova" : ""}`,
  ]);
}

export function memberLeftLog(input: { userId: string; username: string; joinedAt: Date | null; roles: string[] }): View {
  return logLineView(LogColors.leave, "📤 Saiu", [
    `<@${input.userId}> (${input.username})${input.joinedAt ? ` · tinha entrado ${discordTime(input.joinedAt, "R")}` : ""}`,
    input.roles.length > 0 && `Cargos: ${truncate(input.roles.map((id) => `<@&${id}>`).join(" "), 900)}`,
  ]);
}

export function memberUpdatedLog(input: { userId: string; added: string[]; removed: string[]; nickname?: { before: string | null; after: string | null } }): View {
  return logLineView(LogColors.role, "👤 Membro alterado", [
    `<@${input.userId}>`,
    input.added.length > 0 && `➕ ${input.added.map((id) => `<@&${id}>`).join(" ")}`,
    input.removed.length > 0 && `➖ ${input.removed.map((id) => `<@&${id}>`).join(" ")}`,
    input.nickname && `Apelido: ${input.nickname.before ?? "—"} → ${input.nickname.after ?? "—"}`,
  ]);
}

export function banLog(input: { userId: string; username: string; banned: boolean; reason: string | null }): View {
  return logLineView(LogColors.ban, input.banned ? "🔨 Banido" : "🕊️ Desbanido", [
    `<@${input.userId}> (${input.username})`,
    input.reason && `Motivo: ${truncate(input.reason, 300)}`,
  ]);
}

export function timeoutLog(input: { userId: string; until: Date | null }): View {
  return logLineView(LogColors.role, input.until ? "🔇 Castigo" : "🔊 Castigo acabou", [
    `<@${input.userId}>${input.until ? ` até ${discordTime(input.until, "f")}` : ""}`,
  ]);
}
