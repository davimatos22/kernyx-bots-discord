// /ranking — quem mais comprou na loja.
import { InteractionContextType, SlashCommandBuilder } from "discord.js";
import { getSettings } from "../../modules/settings/settings.service.js";
import { getTopBuyers } from "../../modules/stats/stats.service.js";
import { openView } from "../respond.js";
import type { SlashCommand } from "../types.js";
import { rankingView } from "../ui/ranking.ui.js";
import { hexToColor } from "../ui/theme.js";

export const rankingCommand: SlashCommand = {
  data: new SlashCommandBuilder()
    .setName("ranking")
    .setDescription("Quem mais comprou na loja")
    .setContexts(InteractionContextType.Guild)
    .addStringOption((o) =>
      o
        .setName("periodo")
        .setDescription("De quando")
        .addChoices({ name: "Últimos 30 dias", value: "mes" }, { name: "Desde sempre", value: "sempre" }),
    ),
  execute: (i) =>
    openView(i, async () => {
      const period = (i.options.getString("periodo") ?? "mes") as "mes" | "sempre";
      const [buyers, settings] = await Promise.all([getTopBuyers(period === "mes" ? 30 : null), getSettings()]);
      return rankingView({ buyers, period, color: hexToColor(settings.storeColor), viewerId: i.user.id });
    }),
};
