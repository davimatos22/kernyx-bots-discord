// /config pagamentos: como a loja recebe (PIX manual ou Mercado Pago) e a conta conectada.
// A tela sempre diz onde a pessoa está, o que já funciona, o que falta e o que cada botão faz.
import { ButtonStyle } from "discord.js";
import type { PaymentIntegration } from "../../generated/prisma/client.js";
import type { IntegrationState } from "../../modules/payments/integration.js";
import { discordTime, truncate } from "../../utils/text.js";
import { CID } from "../custom-ids.js";
import type { View } from "../types.js";
import { withCharacter } from "./characters.js";
import { button, card, divider, facts, gallery, linkButton, row, text } from "./v2.js";

interface PaymentSettingsInput {
  color: number;
  mode: "pix_manual" | "mercado_pago";
  state: IntegrationState;
  integration: PaymentIntegration | null;
  /** Link (assinado, vale 15 minutos) para conectar a conta no site do Kernyx. null = site ainda não configurado. */
  connectUrl: string | null;
  /** PIX manual da loja (chave com parte escondida), ou null se ainda não configurado. */
  pix: { keyHint: string; name: string; city: string; fromFile: boolean } | null;
}

function mercadoPagoLine(input: PaymentSettingsInput): string {
  const account = input.integration;
  const who = account ? `**${account.accountName ?? `conta ${account.accountId}`}**${account.accountEmailHint ? ` (${account.accountEmailHint})` : ""}` : "";
  switch (input.state) {
    case "not_configured":
      return "⚪ Ainda não disponível neste bot (falta o site do Kernyx ficar no ar).";
    case "not_connected":
      return "⚪ Nenhuma conta conectada.";
    case "connected":
      return `🟢 Conectado: ${who}${account?.lastCheckedAt ? ` · conferido ${discordTime(account.lastCheckedAt, "R")}` : ""}`;
    case "error":
      return `🟡 ${who} com problema: ${truncate(account?.lastError ?? "o último teste falhou", 300)}`;
    case "expired":
      return `🔴 ${who}: a autorização venceu. Conecte de novo.`;
    case "revoked":
      return `🔴 ${who}: a autorização foi tirada no Mercado Pago. Conecte de novo.`;
  }
}

function nextStep(input: PaymentSettingsInput): string {
  if (input.mode === "pix_manual" && !input.pix) {
    return "⛔ A loja **ainda não tem chave PIX** e não consegue vender. Clique em **Configurar PIX manual**.";
  }
  if (input.mode === "mercado_pago") {
    if (input.state === "connected") return "✅ Tudo pronto: cada pedido ganha um PIX próprio e o Kex confirma e entrega sozinho.";
    if (input.state === "error") return "⚠️ Clique em **Testar conexão**. Se continuar com erro, confira se a conta tem chave PIX cadastrada no app do Mercado Pago.";
    return "⛔ As compras estão **pausadas**: conecte a conta de novo ou volte para o PIX manual.";
  }
  switch (input.state) {
    case "not_configured":
      return "A loja recebe pelo PIX manual. O Mercado Pago fica disponível quando o site do Kernyx estiver no ar.";
    case "not_connected":
      return "Quer confirmação automática? **1.** Conecte sua conta do Mercado Pago. **2.** Teste. **3.** Clique em **Usar Mercado Pago**.";
    case "connected":
      return "Conta pronta. Clique em **Usar Mercado Pago** para os próximos pedidos saírem por ela.";
    default:
      return "Conecte a conta de novo para poder usar o Mercado Pago.";
  }
}

export function paymentSettingsView(input: PaymentSettingsInput): View {
  const { integration, state, mode } = input;
  const automatic = mode === "mercado_pago";

  const connect = input.connectUrl
    ? linkButton(input.connectUrl, integration ? "Conectar outra conta" : "Conectar Mercado Pago", "🔗")
    : button(CID.paymentSettingsUnavailable, "Conectar Mercado Pago", ButtonStyle.Secondary, "🔗").setDisabled(true);
  const actions = [button(CID.paymentSettingsPix, input.pix ? "Configurar PIX manual" : "Configurar PIX", input.pix ? ButtonStyle.Secondary : ButtonStyle.Success, "💠"), connect];
  if (integration) actions.push(button(CID.paymentSettingsTest, "Testar conexão", ButtonStyle.Secondary, "🧪"));

  const modeButtons = [];
  if (automatic) modeButtons.push(button(CID.paymentSettingsMode("pix_manual"), "Voltar ao PIX manual", ButtonStyle.Secondary, "💠"));
  else if (state === "connected" || state === "error") {
    modeButtons.push(button(CID.paymentSettingsMode("mercado_pago"), "Usar Mercado Pago", ButtonStyle.Success, "⚡"));
  }
  if (integration) modeButtons.push(button(CID.paymentSettingsDisconnect, "Desconectar", ButtonStyle.Danger, "🔌"));
  modeButtons.push(button(CID.paymentSettingsRefresh, "Atualizar", ButtonStyle.Secondary, "🔄"));

  return {
    components: [
      card(input.color, [
        withCharacter(
          "## 💳 Pagamentos da loja\n" +
            "**PIX manual:** o cliente paga na chave da loja e a equipe confere no app do banco. Sem taxa.\n" +
            "**Mercado Pago:** cada pedido ganha um PIX próprio e o Kex confirma e entrega sozinho.",
          "kex",
          "pensando",
        ),
        divider(),
        text(
          `### Agora: ${automatic ? "⚡ Mercado Pago (automático)" : "💠 PIX manual"}\n` +
            facts([
              [
                "PIX manual",
                input.pix
                  ? `chave \`${input.pix.keyHint}\` · ${input.pix.name} · ${input.pix.city}${input.pix.fromFile ? " (da instalação)" : ""}`
                  : "⚠️ chave não configurada",
              ],
              ["Mercado Pago", mercadoPagoLine(input)],
              integration?.tokenExpiresAt && state !== "expired" && state !== "revoked"
                ? ["Autorização", `renova sozinha (vale até ${discordTime(integration.tokenExpiresAt, "d")})`]
                : null,
            ]),
        ),
        text(`### O que fazer\n${nextStep(input)}`),
        text(
          "-# Ninguém do Kernyx vê sua senha: a conexão é feita no site do Mercado Pago e o acesso fica guardado criptografado. " +
            "O Kernyx não cobra nada por venda; no modo Mercado Pago, o próprio Mercado Pago cobra a tarifa dele.",
        ),
        row(...actions),
        row(...modeButtons),
      ]),
    ],
  };
}

export function disconnectConfirmView(input: { color: number; accountName: string | null; pendingOrders: number }): View {
  return {
    components: [
      card(input.color, [
        text(
          `## 🔌 Desconectar ${input.accountName ? `**${input.accountName}**` : "a conta"}?\n` +
            "A loja volta para o **PIX manual** nos próximos pedidos.\n" +
            (input.pendingOrders > 0
              ? `Os **${input.pendingOrders} pedido(s)** esperando PIX nesta conta continuam sendo conferidos com ela até terminarem.\n`
              : "") +
            "Para tirar o acesso do Kernyx por completo, remova também o aplicativo do Kernyx nas configurações da sua conta do Mercado Pago.",
        ),
        row(
          button(CID.paymentSettingsDisconnectConfirm, "Desconectar", ButtonStyle.Danger, "🔌"),
          button(CID.paymentSettingsRefresh, "Voltar", ButtonStyle.Secondary, "⬅️"),
        ),
      ]),
    ],
  };
}

/** Aviso à equipe: uma conta do Mercado Pago foi conectada à loja. */
export function accountConnectedView(integration: PaymentIntegration): View {
  return {
    components: [
      card(0x22d3ee, [
        text(
          "## 💳 Mercado Pago conectado\n" +
            facts([
              ["Conta", `${integration.accountName ?? integration.accountId}${integration.accountEmailHint ? ` (${integration.accountEmailHint})` : ""}`],
              ["Por", `<@${integration.connectedBy}> ${discordTime(integration.connectedAt, "R")}`],
            ]) +
            "\nOs pedidos só passam a usar esta conta depois de alguém clicar em **Usar Mercado Pago** em /config pagamentos.\n" +
            "-# Não foi você ou alguém da equipe? Desconecte em /config pagamentos e fale com o Kernyx.",
        ),
      ]),
    ],
  };
}

/** Depois de salvar a chave: QR de R$ 1,00 para conferir no app do banco (sem pagar). */
export function pixPreviewCard(color: number, imageName: string): ReturnType<typeof card> {
  return card(color, [
    text(
      "### 🔎 Confira no app do banco\n" +
        "Abra o app do seu banco, vá em **PIX → Ler QR code** e escaneie o código abaixo (R$ 1,00). " +
        "O app deve mostrar **o seu nome**. Se mostrar, está tudo certo. **Não precisa pagar.**",
    ),
    gallery({ url: `attachment://${imageName}`, description: "QR code de teste (R$ 1,00)" }),
  ]);
}

/** Aviso à equipe: a chave PIX da loja foi trocada. */
export function pixKeyChangedView(input: { by: string; keyHint: string; name: string; city: string }): View {
  return {
    components: [
      card(0x32bcad, [
        text(
          "## 💠 Chave PIX da loja alterada\n" +
            facts([
              ["Nova chave", `\`${input.keyHint}\` · ${input.name} · ${input.city}`],
              ["Por", `<@${input.by}> ${discordTime(new Date(), "R")}`],
            ]) +
            "\nOs próximos pedidos usam a chave nova; os que já foram feitos continuam com o PIX que receberam.\n" +
            "-# Não foi você ou alguém da equipe? Corrija em /config pagamentos → Configurar PIX manual.",
        ),
      ]),
    ],
  };
}
