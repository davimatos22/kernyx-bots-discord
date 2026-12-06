// /sorteio — cria, encerra e sorteia de novo.
import {
  ChannelType,
  InteractionContextType,
  PermissionFlagsBits,
  SlashCommandBuilder,
  type AutocompleteInteraction,
} from "discord.js";
import { BusinessRuleError, ValidationError } from "../../lib/errors.js";
import { getGiveaway, parseDuration, searchGiveaways } from "../../modules/giveaways/giveaway.service.js";
import { truncate } from "../../utils/text.js";
import { endGiveaway, rerollAndAnnounce, startGiveaway } from "../giveaways.js";
import { isStaff, requireStaff } from "../permissions.js";
import { openView } from "../respond.js";
import type { SlashCommand } from "../types.js";
import { messageView } from "../ui/common.js";

export const sorteioCommand: SlashCommand = {
  data: new SlashCommandBuilder()
    .setName("sorteio")
    .setDescription("Sorteios com botão de participar e resultado automático")
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
    .setContexts(InteractionContextType.Guild)
    .addSubcommand((s) =>
      s
        .setName("criar")
        .setDescription("Começa um sorteio num canal")
        .addStringOption((o) => o.setName("premio").setDescription("O que vai ser sorteado").setRequired(true).setMaxLength(200))
        .addStringOption((o) => o.setName("duracao").setDescription("Quanto tempo, ex.: 30m, 2h, 1d 12h").setRequired(true).setMaxLength(20))
        .addChannelOption((o) =>
          o.setName("canal").setDescription("Onde publicar").setRequired(true).addChannelTypes(ChannelType.GuildText, ChannelType.GuildAnnouncement),
        )
        .addIntegerOption((o) => o.setName("ganhadores").setDescription("Quantos ganham (padrão 1)").setMinValue(1).setMaxValue(20))
        .addBooleanOption((o) => o.setName("so_clientes").setDescription("Só quem já comprou na loja pode participar")),
    )
    .addSubcommand((s) =>
      s
        .setName("encerrar")
        .setDescription("Encerra agora e sorteia")
        .addStringOption((o) => o.setName("sorteio").setDescription("Qual").setRequired(true).setAutocomplete(true)),
    )
    .addSubcommand((s) =>
      s
        .setName("sortear-de-novo")
        .setDescription("Sorteia outro ganhador (sem repetir quem já ganhou)")
        .addStringOption((o) => o.setName("sorteio").setDescription("Qual").setRequired(true).setAutocomplete(true))
        .addIntegerOption((o) => o.setName("ganhadores").setDescription("Quantos (padrão 1)").setMinValue(1).setMaxValue(20)),
    ),

  async execute(i) {
    await requireStaff(i);
    const sub = i.options.getSubcommand();
    await openView(i, async () => {
      if (sub === "criar") {
        const minutes = parseDuration(i.options.getString("duracao", true));
        if (minutes === null) throw new ValidationError("Não entendi a duração. Use por exemplo: 30m, 2h, 1d ou 1d 12h.");
        const { url } = await startGiveaway(i.client, {
          channelId: i.options.getChannel("canal", true).id,
          prize: i.options.getString("premio", true),
          winnersCount: i.options.getInteger("ganhadores") ?? 1,
          minutes,
          customersOnly: i.options.getBoolean("so_clientes") ?? false,
          createdBy: i.user.id,
        });
        return messageView("success", `🎁 Sorteio publicado: ${url}`);
      }
      const id = i.options.getString("sorteio", true);
      const giveaway = await getGiveaway(id);
      if (!giveaway) throw new BusinessRuleError("Não encontrei esse sorteio.");
      if (sub === "encerrar") {
        const winners = await endGiveaway(i.client, id);
        if (!winners) throw new BusinessRuleError("Esse sorteio já tinha acabado.");
        return messageView("success", winners.length > 0 ? `🎉 Encerrado. Ganhador(es): ${winners.map((w) => `<@${w}>`).join(", ")}` : "Encerrado sem participantes.");
      }
      const winners = await rerollAndAnnounce(i.client, id, i.options.getInteger("ganhadores") ?? 1);
      return messageView(winners.length > 0 ? "success" : "warning", winners.length > 0 ? `🎉 Novo(s) ganhador(es): ${winners.map((w) => `<@${w}>`).join(", ")}` : "Não sobrou ninguém pra sortear.");
    });
  },

  async autocomplete(i: AutocompleteInteraction) {
    if (!(await isStaff(i))) {
      await i.respond([]);
      return;
    }
    const ended = i.options.getSubcommand() === "sortear-de-novo";
    const list = await searchGiveaways(ended, String(i.options.getFocused()).slice(0, 100));
    await i.respond(list.map((g) => ({ name: truncate(g.prize, 100), value: g.id })));
  },
};
