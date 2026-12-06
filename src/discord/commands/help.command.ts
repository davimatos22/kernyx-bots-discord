// /ajuda — o que o bot faz, os comandos e os primeiros passos (a equipe vê o que já está pronto).
import { InteractionContextType, PermissionFlagsBits, SlashCommandBuilder, type Interaction } from "discord.js";
import { kernyxReportUrl } from "../kernyx-link.js";
import { KERNYX_SUPPORT_URL } from "../../config/constants.js";
import { hasModule, isCentral } from "../../config/env.js";
import { manualPixConfig } from "../../modules/payments/pix-key.js";
import { countActiveProducts } from "../../modules/products/product.service.js";
import { getSettings } from "../../modules/settings/settings.service.js";
import { isAdmin } from "../permissions.js";
import { openView } from "../respond.js";
import type { SlashCommand } from "../types.js";
import type { HelpInput } from "../ui/help.ui.js";
import { helpView } from "../ui/help.ui.js";
import { hexToColor } from "../ui/theme.js";

const NYX_COLOR = 0x22d3ee;

/** Monta o /ajuda (e a mensagem de chegada) com o que já está configurado. */
export async function buildHelpInput(staff: boolean): Promise<HelpInput> {
  const settings = await getSettings();
  const store = hasModule("loja")
    ? {
        steps: [
          {
            done: Boolean(settings.storeChannelId && settings.logChannelId),
            label: "Canais da loja, de logs e de tickets",
            how: "`/config instalar`",
          },
          {
            done: settings.paymentMode === "mercado_pago" || (await manualPixConfig()) !== null,
            label: "Chave PIX para receber",
            how: "`/config pagamentos` → **Configurar PIX**",
          },
          { done: (await countActiveProducts()) > 0, label: "Um produto à venda", how: "`/admin produto listar` → **Novo produto**" },
          { done: Boolean(settings.storePanelMessageId), label: "Painel da loja publicado", how: "`/config publicar-loja`" },
          { done: Boolean(settings.supportRoleId), label: "Cargo de quem atende", how: "`/config cargos suporte:@Suporte`" },
        ],
      }
    : null;
  const security = hasModule("seguranca")
    ? {
        verifyChannelId: settings.verifyChannelId,
        steps: [
          {
            done: Boolean(settings.verifiedRoleId && settings.verifyChannelId && settings.verifyPanelMessageId),
            label: "Verificação com código",
            how: "`/seguranca instalar`",
          },
          { done: Boolean(settings.welcomeChannelId), label: "Boas-vindas com imagem", how: "`/seguranca boasvindas`" },
          { done: settings.automodEnabled, label: "Anti-spam e anti-golpe", how: "`/seguranca automod ligar:true`" },
          { done: Boolean(settings.serverLogChannelId), label: "Registro do servidor", how: "`/seguranca registro`" },
          { done: settings.antinukeEnabled, label: "Proteção contra ataques", how: "`/seguranca antinuke ligar:true`" },
        ],
      }
    : null;
  return {
    store,
    security,
    staff,
    supportUrl: isCentral() ? null : KERNYX_SUPPORT_URL,
    reportUrl: kernyxReportUrl(),
    color: store ? hexToColor(settings.storeColor) : NYX_COLOR,
  };
}

async function isStaffForHelp(i: Interaction): Promise<boolean> {
  return (await isAdmin(i)) || Boolean(i.memberPermissions?.has(PermissionFlagsBits.ManageGuild));
}

export const ajudaCommand: SlashCommand = {
  data: new SlashCommandBuilder()
    .setName("ajuda")
    .setDescription(hasModule("loja") ? "Como usar o Kex: comandos e primeiros passos" : "Como usar a Nyx: comandos e primeiros passos")
    .setContexts(InteractionContextType.Guild),
  execute: (i) => openView(i, async () => helpView(await buildHelpInput(await isStaffForHelp(i)))),
};
