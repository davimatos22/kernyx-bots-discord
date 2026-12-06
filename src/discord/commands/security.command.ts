// /seguranca — verificação de membros com captcha, bloqueio de contas novas e anti-ataque.
import { ChannelType, InteractionContextType, PermissionFlagsBits, SlashCommandBuilder } from "discord.js";
import { specialPermissionHint } from "../kernyx-link.js";
import { BusinessRuleError, ValidationError } from "../../lib/errors.js";
import { audit } from "../../modules/audit/audit.service.js";
import { AuditType } from "../../modules/audit/audit.types.js";
import type { Settings } from "../../modules/settings/settings.definitions.js";
import { getSettings, updateSettings } from "../../modules/settings/settings.service.js";
import { discordTime } from "../../utils/text.js";
import { requireAdmin } from "../permissions.js";
import { openView } from "../respond.js";
import { lockVerification, publishVerifyPanel, refreshVerifyPanel, securityStatusScreen, unlockVerification } from "../security.js";
import { getWritableChannel, isPublicChannel } from "../store-panel.js";
import { sendWelcome } from "../welcome.js";
import { automodPermissionProblems } from "../moderation.js";
import { antinukePermissionProblems, createServerBackup, restorePreview } from "../antinuke.js";
import { latestBackupAt, listServerBackups } from "../../modules/security/backup.service.js";
import { backupCreatedView, backupPreviewView } from "../ui/backup.ui.js";
import { rolePanelModal } from "../ui/role-panel.ui.js";
import { setupSecurity } from "../setup.js";
import { setupResultView } from "../ui/setup.ui.js";
import { gatewayAccess } from "../client.js";
import type { SlashCommand } from "../types.js";
import { withNotice } from "../ui/common.js";

export const segurancaCommand: SlashCommand = {
  data: new SlashCommandBuilder()
    .setName("seguranca")
    .setDescription("Verificação de membros (captcha), contas novas e proteção contra ataques")
    .setDefaultMemberPermissions(PermissionFlagsBits.Administrator)
    .setContexts(InteractionContextType.Guild)
    .addSubcommand((s) => s.setName("ver").setDescription("Mostra a configuração, os números e o que falta ajustar"))
    .addSubcommand((s) =>
      s
        .setName("instalar")
        .setDescription("Cria sozinho o cargo de verificado, os canais de entrada e publica a verificação")
        .addBooleanOption((o) =>
          o
            .setName("esconder_canais")
            .setDescription("Esconde os outros canais de quem ainda não se verificou (muda as permissões dos canais)"),
        ),
    )
    .addSubcommand((s) =>
      s
        .setName("configurar")
        .setDescription("Define o canal, o cargo e as regras da verificação")
        .addChannelOption((o) =>
          o
            .setName("canal")
            .setDescription("Canal onde fica o botão de verificação (visível para todos)")
            .addChannelTypes(ChannelType.GuildText),
        )
        .addRoleOption((o) => o.setName("cargo").setDescription("Cargo dado a quem se verifica (ele libera os canais)"))
        .addChannelOption((o) =>
          o
            .setName("logs")
            .setDescription("Canal PRIVADO da equipe para os avisos (ataques, problemas)")
            .addChannelTypes(ChannelType.GuildText),
        )
        .addIntegerOption((o) =>
          o
            .setName("idade_minima_dias")
            .setDescription("Contas do Discord mais novas que isso não entram (0 = sem limite; padrão 7)")
            .setMinValue(0)
            .setMaxValue(365),
        )
        .addIntegerOption((o) =>
          o
            .setName("limite_ataque")
            .setDescription("Verificações por minuto que trancam tudo por 10 min (0 = desligado; padrão 15)")
            .setMinValue(0)
            .setMaxValue(200),
        ),
    )
    .addSubcommand((s) =>
      s
        .setName("boasvindas")
        .setDescription("Recebe quem entra no servidor com uma imagem e avisa quem saiu")
        .addChannelOption((o) =>
          o.setName("canal").setDescription("Canal de entrada (onde a Nyx recebe quem chega)").addChannelTypes(ChannelType.GuildText),
        )
        .addChannelOption((o) =>
          o
            .setName("geral")
            .setDescription("Canal onde sai \"fulano chegou\" depois da verificação (ex.: #geral)")
            .addChannelTypes(ChannelType.GuildText),
        )
        .addStringOption((o) =>
          o.setName("mensagem").setDescription("Texto extra (ex.: Lê as regras em #regras). Escreva - para apagar").setMaxLength(500),
        )
        .addBooleanOption((o) => o.setName("saida").setDescription("Avisar quando alguém sai do servidor"))
        .addBooleanOption((o) => o.setName("testar").setDescription("Manda uma boas-vindas de teste com você"))
        .addBooleanOption((o) => o.setName("desligar").setDescription("Desliga as boas-vindas")),
    )
    .addSubcommand((s) =>
      s
        .setName("automod")
        .setDescription("Anti-spam: links, convites, golpes, flood e menções em massa")
        .addBooleanOption((o) => o.setName("ligar").setDescription("Liga ou desliga a moderação automática"))
        .addStringOption((o) =>
          o
            .setName("links")
            .setDescription("O que fazer com links")
            .addChoices(
              { name: "Bloquear só convites de outros servidores", value: "invites" },
              { name: "Bloquear qualquer link", value: "all" },
              { name: "Liberar links e convites", value: "off" },
            ),
        )
        .addRoleOption((o) => o.setName("liberar_cargo").setDescription("Esse cargo pode mandar links e convites (ex.: Parceiro)"))
        .addChannelOption((o) =>
          o.setName("liberar_canal").setDescription("Links e convites liberados nesse canal (ex.: #parcerias)").addChannelTypes(ChannelType.GuildText, ChannelType.GuildAnnouncement, ChannelType.GuildForum),
        )
        .addRoleOption((o) => o.setName("tirar_cargo").setDescription("Tira esse cargo da lista de liberados"))
        .addChannelOption((o) => o.setName("tirar_canal").setDescription("Tira esse canal da lista de liberados"))
        .addBooleanOption((o) => o.setName("golpes").setDescription("Apagar golpes (sites falsos, \"Nitro grátis\")"))
        .addBooleanOption((o) => o.setName("flood").setDescription("Apagar flood (muitas mensagens seguidas ou repetidas)"))
        .addIntegerOption((o) =>
          o.setName("mencoes").setDescription("Menções numa mensagem que contam como spam (0 = desligado)").setMinValue(0).setMaxValue(50),
        )
        .addIntegerOption((o) =>
          o.setName("castigo_minutos").setDescription("Castigo para golpe, flood e menções (0 = só apaga)").setMinValue(0).setMaxValue(10_080),
        )
        .addIntegerOption((o) =>
          o.setName("avisos_para_castigo").setDescription("Avisos do /moderar avisar que viram castigo (0 = desligado)").setMinValue(0).setMaxValue(20),
        ),
    )
    .addSubcommand((s) =>
      s
        .setName("registro")
        .setDescription("Registro do servidor: mensagens apagadas/editadas, entradas, cargos e banimentos")
        .addChannelOption((o) => o.setName("canal").setDescription("Canal PRIVADO do registro").addChannelTypes(ChannelType.GuildText))
        .addBooleanOption((o) => o.setName("desligar").setDescription("Desliga o registro")),
    )
    .addSubcommand((s) =>
      s
        .setName("antinuke")
        .setDescription("Proteção contra alguém apagando canais e cargos ou banindo em massa")
        .addBooleanOption((o) => o.setName("ligar").setDescription("Liga ou desliga a proteção"))
        .addIntegerOption((o) =>
          o.setName("limite").setDescription("Ações destrutivas em 1 minuto que disparam a proteção (padrão 3)").setMinValue(2).setMaxValue(50),
        ),
    )
    .addSubcommand((s) =>
      s
        .setName("backup")
        .setDescription("Cópia de segurança dos cargos e canais (a Nyx também faz uma por dia)")
        .addBooleanOption((o) => o.setName("restaurar").setDescription("Mostra o que sumiu desde a última cópia, para restaurar")),
    )
    .addSubcommand((s) =>
      s
        .setName("cargos")
        .setDescription("Publica um painel onde cada membro pega ou tira cargos com um clique")
        .addChannelOption((o) =>
          o.setName("canal").setDescription("Canal do painel").setRequired(true).addChannelTypes(ChannelType.GuildText, ChannelType.GuildAnnouncement),
        ),
    )
    .addSubcommand((s) => s.setName("publicar").setDescription("Publica (ou atualiza) o painel de verificação no canal"))
    .addSubcommand((s) =>
      s
        .setName("trancar")
        .setDescription("Pausa a verificação (ex.: durante um ataque)")
        .addIntegerOption((o) =>
          o.setName("minutos").setDescription("Por quantos minutos (vazio = até destrancar)").setMinValue(1).setMaxValue(10_080),
        ),
    )
    .addSubcommand((s) => s.setName("destrancar").setDescription("Reabre a verificação")),

  async execute(i) {
    await requireAdmin(i);
    const guild = i.guild;
    if (!guild) throw new BusinessRuleError("Use este comando dentro do servidor.");
    const sub = i.options.getSubcommand();

    // O formulário precisa ser a primeira resposta (antes do "pensando...").
    if (sub === "cargos") {
      const channel = i.options.getChannel("canal", true);
      await getWritableChannel(i.client, channel.id);
      await i.showModal(rolePanelModal(channel.id));
      return;
    }

    await openView(i, async () => {
      switch (sub) {
        case "ver":
          return securityStatusScreen(guild);

        case "instalar": {
          const hideChannels = i.options.getBoolean("esconder_canais") ?? false;
          const lines = await setupSecurity(guild, i.user.id, { hideChannels });
          return setupResultView({
            title: "🛡️ Segurança instalada",
            who: "nyx",
            lines,
            next: [
              "Em Configurações do servidor → Cargos, deixe o cargo da Nyx **acima** do cargo Verificado.",
              hideChannels
                ? "Teste com uma conta secundária: ela só deve ver a entrada até se verificar."
                : "Pra esconder o resto do servidor de quem não se verificou, rode de novo com **esconder_canais:true**.",
              "Confira tudo com **/seguranca ver**.",
            ],
          });
        }

        case "configurar": {
          const channel = i.options.getChannel("canal");
          const role = i.options.getRole("cargo");
          const minDays = i.options.getInteger("idade_minima_dias");
          const raidLimit = i.options.getInteger("limite_ataque");
          const logs = i.options.getChannel("logs");
          if (!channel && !role && !logs && minDays === null && raidLimit === null) {
            throw new ValidationError("Informe pelo menos uma opção (canal, cargo, logs, idade mínima ou limite de ataque).");
          }
          const changes: Partial<Settings> = {};
          if (channel) {
            await getWritableChannel(i.client, channel.id);
            changes.verifyChannelId = channel.id;
            changes.verifyPanelMessageId = null;
          }
          if (role) {
            if (role.id === guild.id) throw new ValidationError("O cargo @everyone não pode ser o cargo de verificado.");
            if (role.managed) throw new ValidationError("Esse cargo é de uma integração/bot e não pode ser usado.");
            changes.verifiedRoleId = role.id;
          }
          if (logs) {
            const logsChannel = await getWritableChannel(i.client, logs.id);
            if (isPublicChannel(logsChannel)) {
              throw new BusinessRuleError(
                `O canal ${logsChannel.toString()} está visível para todos. Tire o "Ver canal" do @everyone e libere só para a equipe.`,
              );
            }
            changes.logChannelId = logs.id;
          }
          if (minDays !== null) changes.verifyMinAccountDays = minDays;
          if (raidLimit !== null) changes.verifyRaidLimit = raidLimit;

          await updateSettings(changes, i.user.id);
          await audit({
            type: AuditType.SettingsUpdated,
            actorId: i.user.id,
            targetType: "settings",
            targetId: Object.keys(changes).join(","),
            summary: "Verificação de membros configurada.",
          });
          await refreshVerifyPanel(i.client);
          return withNotice(await securityStatusScreen(guild), {
            kind: "success",
            text: `✅ Verificação configurada.${channel ? " Agora publique o painel com /seguranca publicar." : ""}`,
          });
        }

        case "boasvindas": {
          if (i.options.getBoolean("desligar")) {
            await updateSettings({ welcomeChannelId: null, welcomeGeneralChannelId: null }, i.user.id);
            return withNotice(await securityStatusScreen(guild), { kind: "success", text: "✅ Boas-vindas desligadas." });
          }
          const entry = i.options.getChannel("canal");
          const general = i.options.getChannel("geral");
          const message = i.options.getString("mensagem");
          const leave = i.options.getBoolean("saida");
          const test = i.options.getBoolean("testar") ?? false;
          const changes: Partial<Settings> = {};
          if (entry) {
            await getWritableChannel(i.client, entry.id);
            changes.welcomeChannelId = entry.id;
          }
          if (general) {
            await getWritableChannel(i.client, general.id);
            changes.welcomeGeneralChannelId = general.id;
          }
          if (message !== null) changes.welcomeMessage = message.trim() === "-" ? null : message.trim();
          if (leave !== null) changes.welcomeLeave = leave;
          if (Object.keys(changes).length === 0 && !test) {
            throw new ValidationError("Escolha o canal de entrada (canal:), o canal geral (geral:) ou use testar:true.");
          }
          if (Object.keys(changes).length > 0) await updateSettings(changes, i.user.id);

          const notes: string[] = ["✅ Boas-vindas configuradas."];
          if (!gatewayAccess().members) {
            notes.push(
              `⚠️ Sem a permissão especial de membros, o Discord não avisa quem entrou: ${specialPermissionHint("Server Members Intent")}.`,
            );
          }
          if (test) {
            const member = await guild.members.fetch(i.user.id);
            notes.push((await sendWelcome(member)) ? "📨 A Nyx mandou uma boas-vindas de teste com você." : "⚠️ Configure o canal de entrada para testar.");
          }
          return withNotice(await securityStatusScreen(guild), { kind: notes.length > 1 ? "warning" : "success", text: notes.join("\n") });
        }

        case "automod": {
          const current = await getSettings();
          const changes: Partial<Settings> = {};
          const on = i.options.getBoolean("ligar");
          if (on !== null) changes.automodEnabled = on;
          const links = i.options.getString("links");
          if (links) changes.automodLinks = links as Settings["automodLinks"];
          const scam = i.options.getBoolean("golpes");
          if (scam !== null) changes.automodScam = scam;
          const spam = i.options.getBoolean("flood");
          if (spam !== null) changes.automodSpam = spam;
          const mentions = i.options.getInteger("mencoes");
          if (mentions !== null) changes.automodMentionLimit = mentions;
          const timeout = i.options.getInteger("castigo_minutos");
          if (timeout !== null) changes.automodTimeoutMinutes = timeout;
          const warnLimit = i.options.getInteger("avisos_para_castigo");
          if (warnLimit !== null) changes.modWarnLimit = warnLimit;

          const roles = new Set(current.automodAllowedRoleIds);
          const addRole = i.options.getRole("liberar_cargo");
          const removeRole = i.options.getRole("tirar_cargo");
          if (addRole) roles.add(addRole.id);
          if (removeRole) roles.delete(removeRole.id);
          if (addRole || removeRole) changes.automodAllowedRoleIds = [...roles];
          const channels = new Set(current.automodAllowedChannelIds);
          const addChannel = i.options.getChannel("liberar_canal");
          const removeChannel = i.options.getChannel("tirar_canal");
          if (addChannel) channels.add(addChannel.id);
          if (removeChannel) channels.delete(removeChannel.id);
          if (addChannel || removeChannel) changes.automodAllowedChannelIds = [...channels];

          if (Object.keys(changes).length === 0) throw new ValidationError("Escolha pelo menos uma opção (ex.: ligar:true).");
          await updateSettings(changes, i.user.id);

          const notes = ["✅ Moderação automática atualizada."];
          if (!gatewayAccess().messageContent) {
            notes.push(`⚠️ Sem a permissão especial de mensagens, a Nyx não lê as mensagens: ${specialPermissionHint("Message Content Intent")}.`);
          }
          const missing = automodPermissionProblems(guild.members.me);
          if (missing.length > 0) notes.push(`⚠️ A Nyx precisa das permissões: ${missing.join(", ")}.`);
          return withNotice(await securityStatusScreen(guild), { kind: notes.length > 1 ? "warning" : "success", text: notes.join("\n") });
        }

        case "registro": {
          if (i.options.getBoolean("desligar")) {
            await updateSettings({ serverLogChannelId: null }, i.user.id);
            return withNotice(await securityStatusScreen(guild), { kind: "success", text: "✅ Registro do servidor desligado." });
          }
          const target = i.options.getChannel("canal");
          if (!target) throw new ValidationError("Escolha o canal do registro (canal:) ou use desligar:true.");
          const channel = await getWritableChannel(i.client, target.id);
          if (isPublicChannel(channel)) {
            throw new BusinessRuleError(
              `O canal ${channel.toString()} está visível para todos. O registro mostra mensagens apagadas: deixe ele só para a equipe.`,
            );
          }
          await updateSettings({ serverLogChannelId: channel.id }, i.user.id);
          const access = gatewayAccess();
          const notes = [`✅ Registro do servidor em ${channel.toString()}.`];
          if (!access.messageContent) notes.push(`⚠️ Mensagens apagadas e editadas não aparecem: ${specialPermissionHint("Message Content Intent")}.`);
          if (!access.members) notes.push(`⚠️ Entradas, saídas e cargos não aparecem: ${specialPermissionHint("Server Members Intent")}.`);
          return withNotice(await securityStatusScreen(guild), { kind: notes.length > 1 ? "warning" : "success", text: notes.join("\n") });
        }

        case "antinuke": {
          const changes: Partial<Settings> = {};
          const on = i.options.getBoolean("ligar");
          if (on !== null) changes.antinukeEnabled = on;
          const limit = i.options.getInteger("limite");
          if (limit !== null) changes.antinukeLimit = limit;
          if (Object.keys(changes).length === 0) throw new ValidationError("Escolha ligar: ou limite:.");
          await updateSettings(changes, i.user.id);
          const missing = antinukePermissionProblems(guild);
          const notes = ["✅ Proteção contra nuke atualizada."];
          if (missing.length > 0) notes.push(`⚠️ A Nyx precisa das permissões: ${missing.join(", ")}. E o cargo dela deve ficar no topo da lista.`);
          if (!(await latestBackupAt())) {
            await createServerBackup(guild, i.user.id);
            notes.push("💾 A Nyx fez a primeira cópia de segurança do servidor.");
          }
          return withNotice(await securityStatusScreen(guild), { kind: missing.length > 0 ? "warning" : "success", text: notes.join("\n") });
        }

        case "backup": {
          if (i.options.getBoolean("restaurar")) {
            const [latest] = await listServerBackups();
            if (!latest) throw new BusinessRuleError("Ainda não há cópia de segurança. Rode /seguranca backup para criar uma.");
            const preview = await restorePreview(guild, latest.id);
            if (!preview) throw new BusinessRuleError("Não encontrei a cópia.");
            return backupPreviewView({
              backupId: latest.id,
              createdAt: preview.backup.createdAt,
              roles: preview.missing.roles,
              channels: preview.missing.channels,
              totalRoles: preview.backup.snapshot.roles.length,
              totalChannels: preview.backup.snapshot.channels.length,
            });
          }
          const created = await createServerBackup(guild, i.user.id);
          return backupCreatedView({ roles: created.roles, channels: created.channels, members: gatewayAccess().members });
        }

        case "publicar": {
          const { url, created } = await publishVerifyPanel(i.client, i.user.id);
          return withNotice(await securityStatusScreen(guild), {
            kind: "success",
            text: created ? `✅ Painel de verificação publicado: ${url}` : `✅ Painel de verificação atualizado: ${url}`,
          });
        }

        case "trancar": {
          const until = await lockVerification(i.client, i.user.id, i.options.getInteger("minutos"));
          return withNotice(await securityStatusScreen(guild), {
            kind: "warning",
            text:
              until.getFullYear() >= 9999
                ? "🔒 Verificação trancada até você usar /seguranca destrancar."
                : `🔒 Verificação trancada até ${discordTime(until, "t")}.`,
          });
        }

        case "destrancar":
          await unlockVerification(i.client, i.user.id);
          return withNotice(await securityStatusScreen(guild), { kind: "success", text: "🔓 Verificação reaberta." });

        default:
          throw new ValidationError("Subcomando desconhecido.");
      }
    });
  },
};
