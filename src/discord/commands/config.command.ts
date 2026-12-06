// /config — configurações da loja pelo próprio Discord (somente administradores).
import {
  ChannelType,
  InteractionContextType,
  PermissionFlagsBits,
  SlashCommandBuilder,
  type ChatInputCommandInteraction,
  type Client,
} from "discord.js";
import {
  MAX_ORDER_EXPIRATION_MINUTES,
  MAX_REMINDER_MINUTES,
  MIN_ORDER_EXPIRATION_MINUTES,
  MIN_REMINDER_MINUTES,
} from "../../config/constants.js";
import { env, isCentral } from "../../config/env.js";
import { BusinessRuleError, ValidationError } from "../../lib/errors.js";
import { currentLicense } from "../../modules/licenses/license-guard.js";
import { syncAllTenantLicenses } from "../../modules/licenses/license-sync.service.js";
import { getPaymentSetup } from "../../modules/payments/provider.service.js";
import { manualPixConfig } from "../../modules/payments/pix-key.js";
import { paymentSettingsScreen } from "../interactions/payment-settings.handlers.js";
import { licenseLine } from "../license-notices.js";
import { tenantsScreen } from "../screens/stores.screens.js";
import type { Settings } from "../../modules/settings/settings.definitions.js";
import { getSettings, updateSettings } from "../../modules/settings/settings.service.js";
import { requireAdmin } from "../permissions.js";
import { backupNow } from "../db-backup.js";
import { listBackups } from "../../lib/backup.js";
import { databaseBackupView } from "../ui/backup.ui.js";
import { openView } from "../respond.js";
import { getWritableChannel, isPublicChannel, publishStorePanel, refreshStorePanel } from "../store-panel.js";
import { setupStore } from "../setup.js";
import { saveSettings, setCartChannels, setOrderTimes, setStaffRoles, setStoreChannels, setTicketSettings } from "../actions/settings.js";
import { setupResultView } from "../ui/setup.ui.js";
import type { SlashCommand, View } from "../types.js";
import { settingsView } from "../ui/admin.ui.js";
import { withNotice } from "../ui/common.js";
import { storeMessagesModal } from "../ui/modals.js";

const REMOVABLE: Record<string, { key: keyof Settings; label: string }> = {
  loja: { key: "storeChannelId", label: "canal da loja" },
  logs: { key: "logChannelId", label: "canal de logs" },
  avaliacoes: { key: "reviewsChannelId", label: "canal de avaliações" },
  tickets: { key: "ticketCategoryId", label: "categoria dos tickets" },
  admin: { key: "adminRoleId", label: "cargo de administrador" },
  suporte: { key: "supportRoleId", label: "cargo de suporte" },
  cliente: { key: "customerRoleId", label: "cargo de cliente" },
};

/** Problemas de configuração que a equipe precisa saber. */
async function settingsWarnings(client: Client, settings: Settings): Promise<string[]> {
  const warnings: string[] = [];
  if (settings.logChannelId) {
    const logs = await getWritableChannel(client, settings.logChannelId).catch(() => null);
    if (!logs) warnings.push("O bot não consegue escrever no canal de logs.");
    else if (isPublicChannel(logs)) {
      warnings.push(`O canal de logs ${logs.toString()} está **visível para todos**: lá aparecem nomes de pagadores e comprovantes. Esconda-o do @everyone.`);
    }
  } else {
    warnings.push("Sem canal de logs, a equipe não recebe os avisos de pagamento. Use /config canais logs:#canal.");
  }
  if (!settings.supportRoleId) warnings.push("Sem cargo de suporte, ninguém é marcado quando chega um pagamento ou ticket.");
  if (!settings.storePanelMessageId) warnings.push("O painel da loja ainda não foi publicado: /config publicar-loja.");
  const license = licenseLine("kex", await currentLicense("kex"));
  if (license && !license.startsWith("🔑")) warnings.push(license);
  const payments = await getPaymentSetup();
  if (!payments.automatic && !(await manualPixConfig())) {
    warnings.push("A loja **não tem chave PIX** e não consegue vender: configure em **/config pagamentos**.");
  }
  if (payments.automatic && payments.state !== "connected") {
    warnings.push("A loja está no modo Mercado Pago, mas a conta não está funcionando: veja **/config pagamentos**.");
  }
  return warnings;
}

async function settingsScreen(client: Client, message?: string): Promise<View> {
  const settings = await getSettings();
  const view = settingsView(settings, await settingsWarnings(client, settings));
  return message ? withNotice(view, { kind: "success", text: message }) : view;
}

async function saveAndShow(i: ChatInputCommandInteraction, changes: Partial<Settings>, message: string): Promise<View> {
  return settingsScreen(i.client, await saveSettings(changes, i.user.id, message));
}

const configData = new SlashCommandBuilder()
    .setName("config")
    .setDescription("Configurações da loja")
    .setDefaultMemberPermissions(PermissionFlagsBits.Administrator)
    .setContexts(InteractionContextType.Guild)
    .addSubcommand((s) => s.setName("ver").setDescription("Mostra as configurações atuais e avisos"))
    .addSubcommand((s) =>
      s.setName("instalar").setDescription("Cria sozinho os canais, categorias e cargos da loja e publica o painel"),
    )
    .addSubcommand((s) =>
      s
        .setName("canais")
        .setDescription("Define os canais da loja, de logs e de avaliações")
        .addChannelOption((o) =>
          o
            .setName("loja")
            .setDescription("Canal onde o painel da loja fica publicado")
            .addChannelTypes(ChannelType.GuildText, ChannelType.GuildAnnouncement),
        )
        .addChannelOption((o) =>
          o.setName("logs").setDescription("Canal PRIVADO da equipe (pagamentos, logs)").addChannelTypes(ChannelType.GuildText),
        )
        .addChannelOption((o) =>
          o
            .setName("avaliacoes")
            .setDescription("Canal público onde as avaliações dos clientes são publicadas")
            .addChannelTypes(ChannelType.GuildText, ChannelType.GuildAnnouncement),
        ),
    )
    .addSubcommand((s) =>
      s
        .setName("tickets")
        .setDescription("Categoria dos tickets e fechamento automático de tickets parados")
        .addChannelOption((o) =>
          o.setName("categoria").setDescription("Categoria de canais onde os tickets são criados").addChannelTypes(ChannelType.GuildCategory),
        )
        .addIntegerOption((o) =>
          o
            .setName("inatividade_horas")
            .setDescription("Horas sem mensagens até avisar e fechar o ticket (0 = nunca)")
            .setMinValue(0)
            .setMaxValue(720),
        ),
    )
    .addSubcommand((s) =>
      s
        .setName("carrinhos")
        .setDescription("Cada comprador ganha um canal privado para a compra (só ele e a equipe veem)")
        .addChannelOption((o) =>
          o.setName("categoria").setDescription("Categoria onde os canais de carrinho são criados").addChannelTypes(ChannelType.GuildCategory),
        )
        .addChannelOption((o) =>
          o
            .setName("pedidos")
            .setDescription("Categoria dos canais de pedido (pagamento e entrega); sem ela, ficam com os carrinhos")
            .addChannelTypes(ChannelType.GuildCategory),
        )
        .addBooleanOption((o) => o.setName("desligar").setDescription("Volta a fazer as compras em mensagens só para o cliente")),
    )
    .addSubcommand((s) =>
      s
        .setName("cargos")
        .setDescription("Define os cargos de administrador e/ou suporte")
        .addRoleOption((o) => o.setName("admin").setDescription("Cargo com acesso total à administração da loja"))
        .addRoleOption((o) => o.setName("suporte").setDescription("Cargo da equipe de suporte (é marcado nos avisos)"))
        .addRoleOption((o) => o.setName("cliente").setDescription("Cargo dado a quem recebe a primeira compra (ex.: Cliente)")),
    )
    .addSubcommand((s) =>
      s
        .setName("pedidos")
        .setDescription("Prazos dos pedidos e da conferência dos pagamentos")
        .addIntegerOption((o) =>
          o
            .setName("expiracao")
            .setDescription(`Minutos para o cliente pagar (${MIN_ORDER_EXPIRATION_MINUTES} a ${MAX_ORDER_EXPIRATION_MINUTES})`)
            .setMinValue(MIN_ORDER_EXPIRATION_MINUTES)
            .setMaxValue(MAX_ORDER_EXPIRATION_MINUTES),
        )
        .addIntegerOption((o) =>
          o
            .setName("aviso")
            .setDescription(`Lembrar o cliente quantos minutos antes de expirar (${MIN_REMINDER_MINUTES} a ${MAX_REMINDER_MINUTES})`)
            .setMinValue(MIN_REMINDER_MINUTES)
            .setMaxValue(MAX_REMINDER_MINUTES),
        )
        .addIntegerOption((o) =>
          o
            .setName("alerta_conferencia")
            .setDescription("Lembrar a equipe se um pagamento ficar X minutos sem conferência (0 = não lembrar)")
            .setMinValue(0)
            .setMaxValue(1440),
        )
        .addIntegerOption((o) =>
          o
            .setName("limite_conferencia")
            .setDescription("Encerrar o pedido se o pagamento ficar X horas sem conferência (0 = nunca)")
            .setMinValue(0)
            .setMaxValue(720),
        )
        .addIntegerOption((o) =>
          o
            .setName("lembrete_carrinho")
            .setDescription("Lembrar quem esqueceu itens no carrinho depois de X horas (0 = não lembrar)")
            .setMinValue(0)
            .setMaxValue(168),
        ),
    )
    .addSubcommand((s) => s.setName("mensagens").setDescription("Edita título, descrição, cor e imagem da loja"))
    .addSubcommand((s) =>
      s.setName("pagamentos").setDescription("Como a loja recebe: PIX manual ou Mercado Pago com confirmação automática"),
    )
    .addSubcommand((s) => s.setName("publicar-loja").setDescription("Publica (ou atualiza) o painel da loja no canal da loja"))
    .addSubcommand((s) => s.setName("backup").setDescription("Faz um backup de todos os dados da loja agora e mostra os últimos"))
    .addSubcommand((s) =>
      s
        .setName("remover")
        .setDescription("Remove uma configuração de canal ou cargo")
        .addStringOption((o) =>
          o
            .setName("item")
            .setDescription("O que remover")
            .setRequired(true)
            .addChoices(...Object.entries(REMOVABLE).map(([value, { label }]) => ({ name: label, value }))),
        ),
    );

if (isCentral()) {
  configData
    .addSubcommand((s) =>
      s
        .setName("licencas")
        .setDescription("Kernyx: cargos dos planos que valem como licença dos bots dos clientes")
        .addRoleOption((o) => o.setName("kex").setDescription("Cargo do plano só do Kex (ex.: Cliente Kex)"))
        .addRoleOption((o) => o.setName("nyx").setDescription("Cargo do plano só da Nyx (ex.: Cliente Nyx)"))
        .addRoleOption((o) => o.setName("ambos").setDescription("Cargo do plano Kex + Nyx")),
    )
    .addSubcommand((s) => s.setName("clientes").setDescription("Kernyx: os clientes e o plano de cada um"));
}

export const configCommand: SlashCommand = {
  data: configData,

  async execute(i) {
    await requireAdmin(i);
    const sub = i.options.getSubcommand();

    if (sub === "pagamentos") {
      await openView(i, () => paymentSettingsScreen(i));
      return;
    }
    if (sub === "licencas" || sub === "clientes") {
      if (!isCentral()) throw new BusinessRuleError("Esta opção só existe na loja do Kernyx.");
      await openView(i, async () => {
        if (sub === "licencas") {
          const kex = i.options.getRole("kex");
          const nyx = i.options.getRole("nyx");
          const both = i.options.getRole("ambos");
          if (!kex && !nyx && !both) throw new ValidationError("Escolha pelo menos um cargo (kex, nyx ou ambos).");
          // Cada opção troca só o seu cargo; o do plano "ambos" vale para os dois bots.
          const current = (await getSettings()).licenseRoleIds;
          const currentBoth = current.kex.filter((id) => current.nyx.includes(id));
          const bothIds = both ? [both.id] : currentBoth;
          const kexOnly = kex ? [kex.id] : current.kex.filter((id) => !currentBoth.includes(id));
          const nyxOnly = nyx ? [nyx.id] : current.nyx.filter((id) => !currentBoth.includes(id));
          const kexIds = [...new Set([...kexOnly, ...bothIds])];
          const nyxIds = [...new Set([...nyxOnly, ...bothIds])];
          await updateSettings({ licenseRoleIds: { kex: kexIds, nyx: nyxIds } }, i.user.id);
          await syncAllTenantLicenses();
        }
        const view = await tenantsScreen();
        const settings = await getSettings();
        return sub === "licencas"
          ? withNotice(view, {
              kind: "success",
              text: `✅ Cargos dos planos salvos. Kex: ${settings.licenseRoleIds.kex.map((id) => `<@&${id}>`).join(", ") || "—"} · Nyx: ${
                settings.licenseRoleIds.nyx.map((id) => `<@&${id}>`).join(", ") || "—"
              }`,
            })
          : view;
      });
      return;
    }

    if (sub === "mensagens") {
      // O formulário precisa ser a primeira resposta.
      await i.showModal(storeMessagesModal(await getSettings()));
      return;
    }

    await openView(i, async () => {
      switch (sub) {
        case "ver":
          return settingsScreen(i.client);

        case "canais": {
          const message = await setStoreChannels(
            i.client,
            {
              storeChannelId: i.options.getChannel("loja")?.id,
              logChannelId: i.options.getChannel("logs")?.id,
              reviewsChannelId: i.options.getChannel("avaliacoes")?.id,
            },
            i.user.id,
          );
          return settingsScreen(i.client, message);
        }

        case "tickets": {
          const message = await setTicketSettings(
            i.client,
            { ticketCategoryId: i.options.getChannel("categoria")?.id, ticketInactivityHours: i.options.getInteger("inatividade_horas") },
            i.user.id,
          );
          return settingsScreen(i.client, message);
        }

        case "instalar": {
          if (!i.guild) throw new BusinessRuleError("Use este comando dentro do servidor.");
          const lines = await setupStore(i.guild, i.user.id);
          return setupResultView({
            title: "🛒 Loja instalada",
            who: "kex",
            lines,
            next: [
              "Cadastre sua chave PIX: **/config pagamentos** → **Configurar PIX** (sem ela, ninguém consegue pagar).",
              "Cadastre o primeiro produto: **/admin produto listar** → **➕ Novo produto**.",
              "Na tela do produto, clique em **Anunciar** pra postar ele num canal.",
              "Dê o cargo de suporte para quem atende a loja.",
            ],
          });
        }

        case "carrinhos": {
          const turnOff = i.options.getBoolean("desligar") ?? false;
          const message = await setCartChannels(
            i.client,
            turnOff ? { cartCategoryId: null } : { cartCategoryId: i.options.getChannel("categoria")?.id, orderCategoryId: i.options.getChannel("pedidos")?.id },
            i.user.id,
          );
          return settingsScreen(i.client, message);
        }

        case "cargos": {
          const message = await setStaffRoles(
            i.client,
            {
              adminRoleId: i.options.getRole("admin")?.id,
              supportRoleId: i.options.getRole("suporte")?.id,
              customerRoleId: i.options.getRole("cliente")?.id,
            },
            i.user.id,
          );
          return settingsScreen(i.client, message);
        }

        case "pedidos": {
          const message = await setOrderTimes(
            {
              orderExpirationMinutes: i.options.getInteger("expiracao"),
              reminderMinutesBefore: i.options.getInteger("aviso"),
              paymentAlertMinutes: i.options.getInteger("alerta_conferencia"),
              paymentTimeoutHours: i.options.getInteger("limite_conferencia"),
              cartReminderHours: i.options.getInteger("lembrete_carrinho"),
            },
            i.user.id,
          );
          return settingsScreen(i.client, message);
        }

        case "backup": {
          const result = await backupNow(i.user.id);
          return databaseBackupView({ result, backups: listBackups(), keep: env.BACKUP_KEEP });
        }

        case "publicar-loja": {
          const { url, created } = await publishStorePanel(i.client, i.user.id);
          return settingsScreen(i.client, created ? `✅ Painel publicado: ${url}` : `✅ Painel atualizado: ${url}`);
        }

        case "remover": {
          const item = REMOVABLE[i.options.getString("item", true)];
          if (!item) throw new ValidationError("Opção inválida.");
          const changes: Partial<Settings> = { [item.key]: null };
          if (item.key === "storeChannelId") changes.storePanelMessageId = null;
          const view = await saveAndShow(i, changes, `✅ Configuração removida: ${item.label}.`);
          await refreshStorePanel(i.client);
          return view;
        }

        default:
          throw new ValidationError("Subcomando desconhecido.");
      }
    });
  },
};
