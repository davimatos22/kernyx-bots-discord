// Painéis de cargos por botão (Nyx): a equipe escolhe os cargos e cada membro
// clica para pegar ou tirar o seu. Só cargos sem permissões de moderação.
import { MessageFlags, type ButtonInteraction, type Guild, type ModalSubmitInteraction } from "discord.js";
import { prisma } from "../database/client.js";
import { BusinessRuleError, ValidationError } from "../lib/errors.js";
import { audit } from "../modules/audit/audit.service.js";
import { AuditType } from "../modules/audit/audit.types.js";
import { getSettings } from "../modules/settings/settings.service.js";
import { FIELD } from "./custom-ids.js";
import { requireAdmin } from "./permissions.js";
import { openView } from "./respond.js";
import { reservedRoleProblem, sellableRoleProblem } from "./role-grants.js";
import { getWritableChannel } from "./store-panel.js";
import type { ComponentHandler } from "./types.js";
import { messageView } from "./ui/common.js";
import { rolePanelView } from "./ui/role-panel.ui.js";
import { hexToColor } from "./ui/theme.js";

/** Confere cada cargo escolhido: o bot precisa conseguir dar e o cargo não pode ser de moderação nem da equipe. */
async function checkRoles(guild: Guild, roleIds: string[]): Promise<void> {
  for (const id of roleIds) {
    const role = guild.roles.cache.get(id);
    if (!role) throw new ValidationError("Um dos cargos não existe mais.");
    const problem = (await reservedRoleProblem(id)) ?? sellableRoleProblem(guild, role);
    if (problem) throw new BusinessRuleError(`${role.toString()}: ${problem.replace("venda", "use")}`);
  }
}

/** Formulário enviado: cria o painel e publica no canal escolhido. */
export const rolePanelSubmit: ComponentHandler<ModalSubmitInteraction> = async (i, [channelId = ""]) => {
  await requireAdmin(i);
  await openView(i, async () => {
    if (!i.guild) throw new ValidationError("Use dentro do servidor.");
    const roleIds = [...i.fields.getSelectedRoles(FIELD.panelRoles, true).keys()];
    if (roleIds.length === 0) throw new ValidationError("Escolha pelo menos um cargo.");
    await checkRoles(i.guild, roleIds);
    const title = i.fields.getTextInputValue(FIELD.panelTitle).trim();
    const description = i.fields.getTextInputValue(FIELD.panelDescription).trim() || null;

    const channel = await getWritableChannel(i.client, channelId);
    const panel = await prisma.rolePanel.create({ data: { channelId, title, description, roleIds, createdBy: i.user.id } });
    const { storeColor } = await getSettings();
    const view = rolePanelView({ panelId: panel.id, title, description, roles: roleIds.map((id) => i.guild!.roles.cache.get(id)!), color: hexToColor(storeColor) });
    const message = await channel.send({ components: view.components, flags: MessageFlags.IsComponentsV2, allowedMentions: { parse: [] } });
    await prisma.rolePanel.update({ where: { id: panel.id }, data: { messageId: message.id } });
    await audit({
      type: AuditType.SettingsUpdated,
      actorId: i.user.id,
      targetType: "role_panel",
      targetId: panel.id,
      summary: `Painel de cargos "${title}" publicado em <#${channelId}> com ${roleIds.length} cargo(s).`,
    });
    return messageView("success", `✅ Painel publicado: ${message.url}`);
  });
};

/** Clique num cargo do painel: pega ou tira. */
export const rolePanelToggle: ComponentHandler<ButtonInteraction> = async (i, [panelId = "", roleId = ""]) => {
  await i.deferReply({ flags: MessageFlags.Ephemeral });
  const panel = await prisma.rolePanel.findUnique({ where: { id: panelId } });
  if (!panel?.roleIds.includes(roleId) || !i.guild) {
    await i.editReply({ content: "Esse botão não funciona mais. Peça para a equipe publicar o painel de novo." });
    return;
  }
  const member = await i.guild.members.fetch(i.user.id);
  const role = i.guild.roles.cache.get(roleId);
  if (!role) {
    await i.editReply({ content: "Esse cargo não existe mais." });
    return;
  }
  const problem = (await reservedRoleProblem(roleId)) ?? sellableRoleProblem(i.guild, role);
  if (problem) {
    await i.editReply({ content: "Não consigo mexer nesse cargo agora. A equipe precisa ajustar as permissões da Nyx." });
    return;
  }
  const has = member.roles.cache.has(roleId);
  if (has) await member.roles.remove(roleId, "Painel de cargos");
  else await member.roles.add(roleId, "Painel de cargos");
  await i.editReply({ content: has ? `➖ Tirei o cargo **${role.name}**.` : `✅ Você agora tem o cargo **${role.name}**.` });
};
