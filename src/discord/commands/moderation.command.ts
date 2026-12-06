// /moderar — avisos (com castigo automático no limite), castigo, expulsão, banimento,
// limpeza de mensagens e histórico de cada membro.
import { InteractionContextType, PermissionFlagsBits, SlashCommandBuilder, type ChatInputCommandInteraction } from "discord.js";
import { BusinessRuleError, PermissionError, ValidationError } from "../../lib/errors.js";
import { countRecentWarnings, listModActions, summarizeModActions } from "../../modules/moderation/moderation.service.js";
import { getSettings } from "../../modules/settings/settings.service.js";
import { logModeration, moderationProblem, warnMember, type ModerationKind } from "../moderation.js";
import { openView } from "../respond.js";
import type { SlashCommand } from "../types.js";
import { messageView } from "../ui/common.js";
import { modHistoryView } from "../ui/moderation.ui.js";

const PERMISSION: Record<string, [bigint, string]> = {
  avisar: [PermissionFlagsBits.ModerateMembers, "Castigar membros"],
  castigo: [PermissionFlagsBits.ModerateMembers, "Castigar membros"],
  "tirar-castigo": [PermissionFlagsBits.ModerateMembers, "Castigar membros"],
  historico: [PermissionFlagsBits.ModerateMembers, "Castigar membros"],
  expulsar: [PermissionFlagsBits.KickMembers, "Expulsar membros"],
  banir: [PermissionFlagsBits.BanMembers, "Banir membros"],
  desbanir: [PermissionFlagsBits.BanMembers, "Banir membros"],
  limpar: [PermissionFlagsBits.ManageMessages, "Gerenciar mensagens"],
};

async function targetMember(i: ChatInputCommandInteraction, kind: ModerationKind) {
  const user = i.options.getUser("membro", true);
  const target = await i.guild!.members.fetch(user.id).catch(() => null);
  if (!target) throw new BusinessRuleError(`${user.toString()} não está no servidor.`);
  const actor = await i.guild!.members.fetch(i.user.id);
  const problem = moderationProblem(actor, target, kind);
  if (problem) throw new BusinessRuleError(problem);
  return target;
}

export const moderarCommand: SlashCommand = {
  data: new SlashCommandBuilder()
    .setName("moderar")
    .setDescription("Avisos, castigos, expulsões, banimentos e limpeza de mensagens")
    .setDefaultMemberPermissions(PermissionFlagsBits.ModerateMembers)
    .setContexts(InteractionContextType.Guild)
    .addSubcommand((s) =>
      s
        .setName("avisar")
        .setDescription("Dá um aviso (no limite de avisos, vira castigo automático)")
        .addUserOption((o) => o.setName("membro").setDescription("Quem recebe o aviso").setRequired(true))
        .addStringOption((o) => o.setName("motivo").setDescription("Por quê").setRequired(true).setMaxLength(400)),
    )
    .addSubcommand((s) =>
      s
        .setName("castigo")
        .setDescription("Silencia o membro por um tempo")
        .addUserOption((o) => o.setName("membro").setDescription("Quem fica de castigo").setRequired(true))
        .addIntegerOption((o) =>
          o.setName("minutos").setDescription("Por quantos minutos (até 28 dias = 40320)").setRequired(true).setMinValue(1).setMaxValue(40_320),
        )
        .addStringOption((o) => o.setName("motivo").setDescription("Por quê").setMaxLength(400)),
    )
    .addSubcommand((s) =>
      s
        .setName("tirar-castigo")
        .setDescription("Tira o castigo antes da hora")
        .addUserOption((o) => o.setName("membro").setDescription("Quem sai do castigo").setRequired(true)),
    )
    .addSubcommand((s) =>
      s
        .setName("expulsar")
        .setDescription("Tira o membro do servidor (ele pode voltar com um convite)")
        .addUserOption((o) => o.setName("membro").setDescription("Quem sai").setRequired(true))
        .addStringOption((o) => o.setName("motivo").setDescription("Por quê").setMaxLength(400)),
    )
    .addSubcommand((s) =>
      s
        .setName("banir")
        .setDescription("Bane do servidor (não volta nem com convite)")
        .addUserOption((o) => o.setName("membro").setDescription("Quem é banido").setRequired(true))
        .addStringOption((o) => o.setName("motivo").setDescription("Por quê").setMaxLength(400))
        .addIntegerOption((o) =>
          o.setName("apagar_dias").setDescription("Apagar as mensagens dele dos últimos dias (0 a 7)").setMinValue(0).setMaxValue(7),
        ),
    )
    .addSubcommand((s) =>
      s
        .setName("desbanir")
        .setDescription("Tira o banimento")
        .addStringOption((o) => o.setName("id").setDescription("ID do Discord da pessoa").setRequired(true).setMaxLength(20))
        .addStringOption((o) => o.setName("motivo").setDescription("Por quê").setMaxLength(400)),
    )
    .addSubcommand((s) =>
      s
        .setName("limpar")
        .setDescription("Apaga as últimas mensagens deste canal")
        .addIntegerOption((o) => o.setName("quantidade").setDescription("Quantas (1 a 100)").setRequired(true).setMinValue(1).setMaxValue(100))
        .addUserOption((o) => o.setName("membro").setDescription("Só as mensagens desse membro")),
    )
    .addSubcommand((s) =>
      s
        .setName("historico")
        .setDescription("Avisos, castigos e punições de um membro")
        .addUserOption((o) => o.setName("membro").setDescription("De quem").setRequired(true)),
    ),

  async execute(i) {
    if (!i.guild) throw new BusinessRuleError("Use este comando dentro do servidor.");
    const sub = i.options.getSubcommand();
    const [permission, label] = PERMISSION[sub] ?? [PermissionFlagsBits.Administrator, "Administrador"];
    if (!i.memberPermissions?.has(permission)) throw new PermissionError(`🔒 Você precisa da permissão **${label}**.`);
    const reason = i.options.getString("motivo");

    await openView(i, async () => {
      switch (sub) {
        case "avisar": {
          const target = await targetMember(i, "timeout");
          const { warnings, autoTimeoutMinutes } = await warnMember(i.client, target, i.user.id, reason!);
          const { modWarnLimit } = await getSettings();
          return messageView(
            autoTimeoutMinutes ? "warning" : "success",
            `⚠️ Aviso dado para ${target.toString()} (${warnings}${modWarnLimit > 0 ? ` de ${modWarnLimit}` : ""} em 30 dias).` +
              (autoTimeoutMinutes ? `\n🔇 Chegou ao limite e ficou de castigo por ${autoTimeoutMinutes} min.` : ""),
          );
        }
        case "castigo": {
          const target = await targetMember(i, "timeout");
          const minutes = i.options.getInteger("minutos", true);
          await target.timeout(minutes * 60_000, reason ?? `Castigo por ${i.user.username}`);
          await logModeration(i.client, { target: target.user, moderatorId: i.user.id, type: "TIMEOUT", reason, durationMinutes: minutes, dm: true });
          return messageView("success", `🔇 ${target.toString()} ficou de castigo por ${minutes} min.`);
        }
        case "tirar-castigo": {
          const target = await targetMember(i, "timeout");
          if (!target.isCommunicationDisabled()) throw new BusinessRuleError(`${target.toString()} não está de castigo.`);
          await target.timeout(null, `Castigo tirado por ${i.user.username}`);
          await logModeration(i.client, { target: target.user, moderatorId: i.user.id, type: "UNTIMEOUT", reason: null });
          return messageView("success", `🔊 ${target.toString()} saiu do castigo.`);
        }
        case "expulsar": {
          const target = await targetMember(i, "kick");
          // A DM sai antes: depois de expulso, o bot não consegue mais mandar mensagem.
          await logModeration(i.client, { target: target.user, moderatorId: i.user.id, type: "KICK", reason, dm: true });
          await target.kick(reason ?? `Expulso por ${i.user.username}`);
          return messageView("success", `👢 ${target.user.username} foi expulso.`);
        }
        case "banir": {
          const user = i.options.getUser("membro", true);
          const member = await i.guild!.members.fetch(user.id).catch(() => null);
          if (member) {
            const actor = await i.guild!.members.fetch(i.user.id);
            const problem = moderationProblem(actor, member, "ban");
            if (problem) throw new BusinessRuleError(problem);
          }
          await logModeration(i.client, { target: user, moderatorId: i.user.id, type: "BAN", reason, dm: Boolean(member) });
          await i.guild!.bans.create(user.id, {
            reason: reason ?? `Banido por ${i.user.username}`,
            deleteMessageSeconds: (i.options.getInteger("apagar_dias") ?? 0) * 86_400,
          });
          return messageView("success", `🔨 ${user.username} foi banido.`);
        }
        case "desbanir": {
          const id = i.options.getString("id", true).trim();
          if (!/^\d{17,20}$/.test(id)) throw new ValidationError("ID inválido. Copie o ID da pessoa (só números).");
          const ban = await i.guild!.bans.fetch(id).catch(() => null);
          if (!ban) throw new BusinessRuleError("Essa pessoa não está banida.");
          await i.guild!.bans.remove(id, reason ?? `Desbanido por ${i.user.username}`);
          await logModeration(i.client, { target: ban.user, moderatorId: i.user.id, type: "UNBAN", reason });
          return messageView("success", `🕊️ ${ban.user.username} foi desbanido.`);
        }
        case "limpar": {
          const channel = i.channel;
          if (!channel || channel.isDMBased() || !("bulkDelete" in channel)) throw new BusinessRuleError("Use num canal de texto do servidor.");
          const amount = i.options.getInteger("quantidade", true);
          const only = i.options.getUser("membro");
          const recent = await channel.messages.fetch({ limit: 100 });
          const chosen = [...recent.values()].filter((m) => !only || m.author.id === only.id).slice(0, amount);
          // O Discord só apaga em massa mensagens com menos de 14 dias.
          const deleted = await channel.bulkDelete(chosen, true);
          if (only) await logModeration(i.client, { target: only, moderatorId: i.user.id, type: "PURGE", reason: `${deleted.size} mensagem(ns) em #${channel.name}` });
          return messageView(
            "success",
            `🧹 ${deleted.size} mensagem(ns) apagada(s)${only ? ` de ${only.toString()}` : ""}.` +
              (deleted.size < chosen.length ? "\n-# Mensagens com mais de 14 dias o Discord não deixa apagar em massa." : ""),
          );
        }
        case "historico": {
          const user = i.options.getUser("membro", true);
          const { modWarnLimit } = await getSettings();
          return modHistoryView({
            target: { id: user.id, username: user.username, avatarUrl: user.displayAvatarURL({ size: 128 }) },
            actions: await listModActions(user.id),
            summary: await summarizeModActions(user.id),
            warnings30d: await countRecentWarnings(user.id),
            warnLimit: modWarnLimit,
          });
        }
        default:
          throw new ValidationError("Subcomando desconhecido.");
      }
    });
  },
};
