// Painel de cargos por botão.
import { ButtonStyle, LabelBuilder, ModalBuilder, RoleSelectMenuBuilder, TextInputBuilder, TextInputStyle, type Role } from "discord.js";
import { truncate } from "../../utils/text.js";
import { CID, FIELD } from "../custom-ids.js";
import type { View } from "../types.js";
import { button, card, row, text } from "./v2.js";

export function rolePanelView(input: { panelId: string; title: string; description: string | null; roles: Role[]; color: number }): View {
  const buttons = input.roles
    .slice(0, 25)
    .map((role) => button(CID.rolePanelToggle(input.panelId, role.id), truncate(role.name, 80), ButtonStyle.Secondary));
  const rows = [];
  for (let start = 0; start < buttons.length; start += 5) rows.push(row(...buttons.slice(start, start + 5)));
  return {
    components: [
      card(input.color, [
        text(
          `## ${truncate(input.title, 200)}\n${input.description ? `${truncate(input.description, 1500)}\n` : ""}` +
            "-# Clique para pegar um cargo; clique de novo para tirar.",
        ),
        ...rows,
      ]),
    ],
  };
}

/** Formulário do /seguranca cargos: quais cargos, título e texto. */
export function rolePanelModal(channelId: string): ModalBuilder {
  return new ModalBuilder()
    .setCustomId(CID.rolePanelSubmit(channelId))
    .setTitle("Painel de cargos")
    .addLabelComponents(
      new LabelBuilder()
        .setLabel("Cargos do painel (até 25)")
        .setDescription("Só cargos sem permissões de moderação, abaixo do cargo da Nyx.")
        .setRoleSelectMenuComponent(new RoleSelectMenuBuilder().setCustomId(FIELD.panelRoles).setMinValues(1).setMaxValues(25)),
      new LabelBuilder()
        .setLabel("Título")
        .setTextInputComponent(
          new TextInputBuilder().setCustomId(FIELD.panelTitle).setStyle(TextInputStyle.Short).setMaxLength(100).setValue("Escolha seus cargos"),
        ),
      new LabelBuilder()
        .setLabel("Texto (opcional)")
        .setTextInputComponent(
          new TextInputBuilder()
            .setCustomId(FIELD.panelDescription)
            .setStyle(TextInputStyle.Paragraph)
            .setRequired(false)
            .setMaxLength(1000)
            .setPlaceholder("Ex.: Pegue os cargos dos jogos que você joga e das notícias que quer receber."),
        ),
    );
}
