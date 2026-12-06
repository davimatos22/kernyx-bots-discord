// Telas da moderação: histórico do membro, aviso por DM e registros da moderação automática.
import type { ModAction, ModActionType } from "../../modules/moderation/moderation.service.js";
import { MOD_ACTION_LABELS } from "../../modules/moderation/moderation.service.js";
import { discordTime, truncate } from "../../utils/text.js";
import type { View } from "../types.js";
import { withCharacter } from "./characters.js";
import { Colors } from "./theme.js";
import { card, divider, facts, section, text } from "./v2.js";

function duration(minutes: number): string {
  if (minutes % 1440 === 0) return `${minutes / 1440} ${minutes === 1440 ? "dia" : "dias"}`;
  if (minutes % 60 === 0) return `${minutes / 60}h`;
  return `${minutes} min`;
}

/** Histórico de moderação de um membro (só a equipe vê). */
export function modHistoryView(input: {
  target: { id: string; username: string; avatarUrl: string | null };
  actions: ModAction[];
  summary: Partial<Record<ModActionType, number>>;
  warnings30d: number;
  warnLimit: number;
}): View {
  const { target, actions, summary } = input;
  const totals = (Object.keys(MOD_ACTION_LABELS) as ModActionType[])
    .filter((type) => summary[type])
    .map((type) => `${MOD_ACTION_LABELS[type]}: **${summary[type]}**`)
    .join(" · ");
  const header =
    `## 📋 Histórico de ${target.username}\n<@${target.id}> · \`${target.id}\`\n` +
    (input.warnLimit > 0 ? `Avisos nos últimos 30 dias: **${input.warnings30d}** de ${input.warnLimit} (no limite vira castigo)` : "");
  const lines = actions.map(
    (a) =>
      `${MOD_ACTION_LABELS[a.type]}${a.durationMinutes ? ` (${duration(a.durationMinutes)})` : ""} · ${discordTime(a.createdAt, "R")}` +
      ` · por ${a.moderatorId === "system" ? "Nyx" : `<@${a.moderatorId}>`}${a.reason ? `\n-# ${truncate(a.reason, 160)}` : ""}`,
  );
  return {
    components: [
      card(Colors.info, [
        target.avatarUrl ? section(header, { thumbnail: target.avatarUrl, description: target.username }) : text(header),
        divider(),
        text(totals || "Nenhuma ocorrência. Membro com ficha limpa."),
        lines.length > 0 && divider(),
        lines.length > 0 && text(truncate(lines.join("\n"), 3000)),
      ]),
    ],
  };
}

const DM_TITLES: Partial<Record<ModActionType, string>> = {
  WARN: "⚠️ Você recebeu um aviso",
  TIMEOUT: "🔇 Você foi colocado de castigo",
  KICK: "👢 Você foi expulso",
  BAN: "🔨 Você foi banido",
};

/** Mensagem privada para quem recebeu a ação (enviada antes de expulsar ou banir). */
export function modDmView(input: { type: ModActionType; guildName: string; reason: string | null; durationMinutes?: number | null }): View {
  return {
    components: [
      card(input.type === "WARN" ? Colors.warning : Colors.danger, [
        withCharacter(
          `## ${DM_TITLES[input.type] ?? MOD_ACTION_LABELS[input.type]}\n` +
            facts([
              ["Servidor", input.guildName],
              input.durationMinutes ? ["Duração", duration(input.durationMinutes)] : null,
              ["Motivo", input.reason ?? "não informado"],
            ]),
          "nyx",
          "neutra",
        ),
      ]),
    ],
  };
}

/** Registro para a equipe quando a Nyx apaga uma mensagem sozinha. */
export function automodLogView(input: {
  userId: string;
  username: string;
  channelId: string;
  reason: string;
  excerpt: string;
  timeoutMinutes: number;
}): View {
  return {
    components: [
      card(Colors.warning, [
        text(
          `### 🛡️ Mensagem apagada · <#${input.channelId}>\n` +
            facts([
              ["Membro", `<@${input.userId}> (${input.username})`],
              ["Motivo", input.reason],
              ["Punição", input.timeoutMinutes > 0 ? `castigo de ${duration(input.timeoutMinutes)}` : "só apagou"],
            ]) +
            (input.excerpt ? `\n\`\`\`\n${truncate(input.excerpt.replace(/`/g, "'"), 400)}\n\`\`\`` : ""),
        ),
      ]),
    ],
  };
}

/** Aviso curto no canal (some sozinho depois de alguns segundos). */
export function automodChannelNotice(userId: string, kind: "invite" | "link" | "scam" | "mentions" | "flood"): string {
  const reasons = {
    invite: "convites de outros servidores não são permitidos aqui",
    link: "links não são permitidos aqui",
    scam: "essa mensagem parecia golpe e foi apagada",
    mentions: "menções em massa não são permitidas",
    flood: "calma! muitas mensagens seguidas",
  } as const;
  return `🛡️ <@${userId}>, ${reasons[kind]}.`;
}
