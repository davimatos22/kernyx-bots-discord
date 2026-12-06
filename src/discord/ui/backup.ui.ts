// Telas da proteção contra nuke e da cópia de segurança do servidor.
import { ButtonStyle } from "discord.js";
import type { ChannelSnapshot, RoleSnapshot } from "../../modules/security/backup.service.js";
import { discordTime, truncate } from "../../utils/text.js";
import { CID } from "../custom-ids.js";
import type { View } from "../types.js";
import { withCharacter } from "./characters.js";
import { Colors } from "./theme.js";
import { button, card, divider, facts, linkButton, row, text } from "./v2.js";

/**
 * Alerta para a equipe e o dono: alguém tentou destruir o servidor.
 * No privado do dono (`dm`), os botões do bot não funcionam: vai um link para o alerta no canal da equipe,
 * onde está o "Ver o que sumiu" (ou o caminho pelo comando, se o canal não recebeu o alerta).
 */
export function nukeAlertView(input: {
  executorId: string;
  count: number;
  result: string;
  latestBackupId: string | null;
  latestBackupAt: Date | null;
  dm?: { staffAlertUrl: string | null };
}): View {
  const restore = input.dm
    ? input.dm.staffAlertUrl
      ? row(linkButton(input.dm.staffAlertUrl, "Abrir o alerta no servidor", "🔎"))
      : text("No servidor, use **/seguranca backup restaurar:true** para ver o que sumiu e restaurar.")
    : row(button(CID.backupPreview(input.latestBackupId ?? ""), "Ver o que sumiu", ButtonStyle.Danger, "🔎"));
  return {
    components: [
      card(Colors.danger, [
        withCharacter(
          "## 🚨 Alguém tentou destruir o servidor\n" +
            `<@${input.executorId}> fez **${input.count} ações destrutivas** (apagar canais ou cargos, banir, expulsar) em menos de 1 minuto.\n` +
            `A Nyx agiu: **${input.result}**.`,
          "nyx",
          "neutra",
        ),
        divider(),
        text(
          input.latestBackupId
            ? `Última cópia de segurança: ${discordTime(input.latestBackupAt!, "R")}. Veja o que sumiu e restaure com um clique.`
            : "Ainda não há cópia de segurança. Crie uma agora com **/seguranca backup** para a próxima vez.",
        ),
        input.latestBackupId && restore,
      ]),
    ],
  };
}

function names(list: { name: string }[], prefix: string): string {
  if (list.length === 0) return "nenhum";
  return truncate(list.map((item) => `${prefix}${item.name}`).join(", "), 900);
}

/** O que a restauração vai recriar, com o botão de confirmar. */
export function backupPreviewView(input: {
  backupId: string;
  createdAt: Date;
  roles: RoleSnapshot[];
  channels: ChannelSnapshot[];
  totalRoles: number;
  totalChannels: number;
}): View {
  const nothing = input.roles.length === 0 && input.channels.length === 0;
  return {
    components: [
      card(nothing ? Colors.success : Colors.warning, [
        text(
          `## 💾 Cópia de segurança de ${discordTime(input.createdAt, "f")}\n` +
            `Ela tem ${input.totalRoles} cargos e ${input.totalChannels} canais.` +
            (nothing ? "\n✅ Nada sumiu desde essa cópia." : "\nRestaurar recria **só o que sumiu**: nada que existe hoje é apagado ou mudado."),
        ),
        !nothing && divider(),
        !nothing &&
          text(
            facts([
              [`Cargos para recriar (${input.roles.length})`, names(input.roles, "@")],
              [`Canais para recriar (${input.channels.length})`, names(input.channels, "#")],
            ]) + "\n-# Quem tinha os cargos recriados ganha eles de volta.",
          ),
        !nothing && row(button(CID.backupRestore(input.backupId), "Restaurar agora", ButtonStyle.Danger, "♻️")),
      ]),
    ],
  };
}

export function backupResultView(input: { roles: number; channels: number; memberRoles: number; failed: string[] }): View {
  return {
    components: [
      card(input.failed.length > 0 ? Colors.warning : Colors.success, [
        text(
          "## ♻️ Restauração concluída\n" +
            facts([
              ["Cargos recriados", String(input.roles)],
              ["Canais recriados", String(input.channels)],
              ["Cargos devolvidos aos membros", String(input.memberRoles)],
            ]) +
            (input.failed.length > 0 ? `\n⚠️ A Nyx não conseguiu recriar: ${truncate(input.failed.join(", "), 800)}` : "") +
            "\n-# Painéis da loja e da verificação que estavam nos canais apagados: publique de novo (/config publicar-loja e /seguranca publicar).",
        ),
      ]),
    ],
  };
}

export function backupCreatedView(input: { roles: number; channels: number; members: boolean }): View {
  return {
    components: [
      card(Colors.success, [
        text(
          `## 💾 Cópia de segurança criada\n${input.roles} cargos e ${input.channels} canais guardados` +
            (input.members ? ", com quem tem cada cargo." : ". Sem a permissão especial de membros, a cópia não guarda quem tem cada cargo.") +
            "\n-# A Nyx também faz uma cópia sozinha todo dia e guarda as 7 últimas.",
        ),
      ]),
    ],
  };
}

/** /config backup: o backup do banco que acabou de sair e os últimos guardados. */
export function databaseBackupView(input: {
  result: { size: number; removed: number; offsite: "sent" | "skipped" | "too_big" | "failed" };
  backups: { createdAt: Date; size: number }[];
  keep: number;
}): View {
  const kb = (bytes: number) => `${Math.max(1, Math.round(bytes / 1024)).toLocaleString("pt-BR")} KB`;
  const copy = {
    sent: "☁️ Cópia criptografada guardada no canal de backups.",
    skipped: "ℹ️ Sem canal de backups configurado: o backup ficou só na hospedagem.",
    too_big: "⚠️ O backup passou de 10 MB e não coube no canal de backups: ele ficou só na hospedagem.",
    failed: "⚠️ A cópia não chegou ao canal de backups. O bot tenta de novo a cada hora.",
  }[input.result.offsite];
  const list = input.backups
    .slice(0, 5)
    .map((b, i) => `${i === 0 ? "🆕" : "▫️"} ${discordTime(b.createdAt, "f")} · ${kb(b.size)}`)
    .join("\n");
  return {
    components: [
      card(input.result.offsite === "failed" || input.result.offsite === "too_big" ? Colors.warning : Colors.success, [
        withCharacter(`## 💾 Backup feito\nTodos os dados da loja foram copiados agora (${kb(input.result.size)}).\n${copy}`, "kex", "joinha"),
        divider(),
        text(
          `### Últimos backups\n${list || "_nenhum_"}\n` +
            `-# O bot também faz um backup sozinho por dia e guarda os ${input.keep} mais recentes` +
            (input.result.removed > 0 ? ` (${input.result.removed} antigo(s) apagado(s) agora).` : "."),
        ),
      ]),
    ],
  };
}
