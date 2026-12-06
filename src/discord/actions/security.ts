// Configurações de segurança da Nyx pedidas pelo painel web: verificação (idade mínima e limite de ataque),
// boas-vindas, registro do servidor, proteção contra nuke e moderação automática. Mesmas conferências do
// /seguranca: canais onde a Nyx consegue escrever, registro só para a equipe, primeira cópia do servidor
// ao ligar a proteção e avisos de permissões que faltam.
import type { Client } from "discord.js";
import { env } from "../../config/env.js";
import { BusinessRuleError } from "../../lib/errors.js";
import { audit } from "../../modules/audit/audit.service.js";
import { AuditType } from "../../modules/audit/audit.types.js";
import { latestBackupAt } from "../../modules/security/backup.service.js";
import type { Settings } from "../../modules/settings/settings.definitions.js";
import { updateSettings } from "../../modules/settings/settings.service.js";
import { antinukePermissionProblems, createServerBackup } from "../antinuke.js";
import { gatewayAccess } from "../client.js";
import { automodPermissionProblems } from "../moderation.js";
import { getWritableChannel, isPublicChannel } from "../store-panel.js";

type SecurityChanges = Partial<
  Pick<
    Settings,
    | "verifyMinAccountDays"
    | "verifyRaidLimit"
    | "welcomeChannelId"
    | "welcomeGeneralChannelId"
    | "welcomeLeave"
    | "welcomeMessage"
    | "serverLogChannelId"
    | "antinukeEnabled"
    | "antinukeLimit"
    | "automodEnabled"
    | "automodLinks"
    | "automodScam"
    | "automodSpam"
    | "automodMentionLimit"
    | "automodTimeoutMinutes"
    | "modWarnLimit"
  >
>;

/** Grava as mudanças e devolve o texto para quem pediu (com os avisos de permissão, se houver). */
export async function saveSecuritySettings(client: Client, changes: SecurityChanges, actorId: string): Promise<string> {
  const keys = Object.keys(changes) as (keyof SecurityChanges)[];
  if (keys.length === 0) throw new BusinessRuleError("Nada mudou.");
  for (const key of ["welcomeChannelId", "welcomeGeneralChannelId"] as const) {
    const id = changes[key];
    if (id) await getWritableChannel(client, id);
  }
  if (changes.serverLogChannelId) {
    const channel = await getWritableChannel(client, changes.serverLogChannelId);
    if (isPublicChannel(channel)) {
      throw new BusinessRuleError(`O canal ${channel.toString()} está visível para todos. O registro mostra mensagens apagadas: deixe ele só para a equipe.`);
    }
  }

  await updateSettings(changes, actorId);
  await audit({
    type: AuditType.SettingsUpdated,
    actorId,
    targetType: "settings",
    targetId: keys.join(","),
    summary: "Segurança do servidor atualizada pelo painel web.",
    data: { keys },
  });

  const notes = ["Segurança atualizada."];
  const guild = await client.guilds.fetch(env.DISCORD_GUILD_ID);
  const access = gatewayAccess();
  if ((changes.automodEnabled || changes.serverLogChannelId) && !access.messageContent) {
    notes.push("⚠️ Sem a permissão especial de mensagens (Message Content Intent), a Nyx não lê as mensagens.");
  }
  if ((changes.welcomeChannelId || changes.serverLogChannelId) && !access.members) {
    notes.push("⚠️ Sem a permissão especial de membros (Server Members Intent), o Discord não avisa quem entrou ou saiu.");
  }
  if (changes.automodEnabled) {
    const missing = automodPermissionProblems(guild.members.me);
    if (missing.length > 0) notes.push(`⚠️ A Nyx precisa das permissões: ${missing.join(", ")}.`);
  }
  if (changes.antinukeEnabled) {
    const missing = antinukePermissionProblems(guild);
    if (missing.length > 0) notes.push(`⚠️ A Nyx precisa das permissões: ${missing.join(", ")}. E o cargo dela deve ficar no topo da lista.`);
    if (!(await latestBackupAt())) {
      await createServerBackup(guild, actorId);
      notes.push("A Nyx fez a primeira cópia de segurança do servidor.");
    }
  }
  return notes.join(" ");
}
