// /painel — estatísticas da loja e filas de trabalho (somente administradores).
import { InteractionContextType, PermissionFlagsBits, SlashCommandBuilder } from "discord.js";
import { STATS_PERIODS, isStatsPeriod } from "../../modules/stats/stats.service.js";
import { panelScreen } from "../interactions/panel.handlers.js";
import { requireAdmin } from "../permissions.js";
import { openView } from "../respond.js";
import type { SlashCommand } from "../types.js";

export const painelCommand: SlashCommand = {
  data: new SlashCommandBuilder()
    .setName("painel")
    .setDescription("Estatísticas de vendas e pendências da loja")
    .setDefaultMemberPermissions(PermissionFlagsBits.Administrator)
    .setContexts(InteractionContextType.Guild)
    .addStringOption((o) =>
      o
        .setName("periodo")
        .setDescription("Período das estatísticas (padrão: hoje)")
        .addChoices(...Object.entries(STATS_PERIODS).map(([value, { label }]) => ({ name: label, value }))),
    ),

  async execute(i) {
    await requireAdmin(i);
    const period = i.options.getString("periodo") ?? "today";
    await openView(i, () => panelScreen(isStatsPeriod(period) ? period : "today"));
  },
};
