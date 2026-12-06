// Central do Kernyx: ficha de cada loja de cliente, alertas de uso indevido e suspensão.
// Os sinais são só para a equipe olhar com atenção: nada é suspenso sozinho.
import { ButtonStyle, LabelBuilder, ModalBuilder, TextInputBuilder, TextInputStyle } from "discord.js";
import { KERNYX_SUPPORT_URL } from "../../config/constants.js";
import type { TenantLicense } from "../../modules/licenses/license-sync.service.js";
import type { StoreReport, StoreSignal } from "../../modules/tenants/store-report.js";
import type { Tenant } from "../../modules/tenants/tenant-registry.js";
import { SUSPENSION_REASON_MAX, SUSPENSION_REASON_MIN, type TenantSuspension } from "../../modules/tenants/tenant-suspension.js";
import { formatBRL } from "../../utils/money.js";
import { discordTime, truncate } from "../../utils/text.js";
import { CID, FIELD } from "../custom-ids.js";
import type { View } from "../types.js";
import { withCharacter } from "./characters.js";
import { planText } from "./tenants.ui.js";
import { Colors } from "./theme.js";
import { button, card, divider, facts, linkButton, row, text } from "./v2.js";

const PRODUCTS_SHOWN = 12;

function situation(tenant: Tenant, suspension: TenantSuspension | null): string {
  if (suspension) {
    return `🚫 **Suspensa** ${discordTime(suspension.at, "R")}${suspension.by ? ` por <@${suspension.by}>` : ""}\n**Motivo:** ${truncate(suspension.reason, 300)}`;
  }
  return tenant.active ? "🟢 Funcionando" : "⏸️ Bots desligados (`npm run cliente -- pausar`)";
}

function movementText(report: StoreReport): string {
  return facts([
    ["Vendas (30 dias)", `${report.sales30d.count} · ${formatBRL(report.sales30d.totalCents)}`],
    ["Pagos sem entrega (+48 h)", String(report.undelivered)],
    ['"Já paguei" não confirmados (7 dias)', String(report.unconfirmedClaims7d)],
    ["Reembolsos (7 dias)", String(report.refunds7d)],
    ["Trocas da chave PIX (7 dias)", String(report.pixKeyChanges7d)],
    [
      "Avaliações",
      report.rating.count > 0
        ? `média ${report.rating.average?.toFixed(1).replace(".", ",")} (${report.rating.count}) · ${report.lowReviews30d} com nota 1 ou 2 em 30 dias`
        : "nenhuma",
    ],
    ["Tickets abertos", String(report.openTickets)],
    ["Último pedido", report.lastOrderAt ? discordTime(report.lastOrderAt, "R") : "nenhum"],
  ]);
}

function productsText(report: StoreReport): string {
  if (report.activeProducts === 0) return "### 📦 Produtos à venda\n_Nenhum._";
  const lines = report.products
    .slice(0, PRODUCTS_SHOWN)
    .map(
      (p) =>
        `${p.flagged.length > 0 ? "⚠️ " : "• "}${truncate(p.name, 60)} · ${formatBRL(p.priceCents)}` +
        (p.flagged.length > 0 ? ` · ${p.flagged.map((w) => `"${w}"`).join(", ")}` : ""),
    );
  const more = report.activeProducts - Math.min(report.products.length, PRODUCTS_SHOWN);
  return `### 📦 Produtos à venda (${report.activeProducts})\n${lines.join("\n")}${more > 0 ? `\n-# … e mais ${more}.` : ""}`;
}

/** Ficha da loja para a equipe do Kernyx (/config clientes → ficha). */
export function storeReportView(input: {
  tenant: Tenant;
  report: StoreReport | null;
  signals: StoreSignal[];
  suspension: TenantSuspension | null;
  license: TenantLicense;
  color: number;
}): View {
  const { tenant, report, signals, suspension, license } = input;
  const now = new Date();
  const modules = [tenant.modules.includes("loja") ? "Kex" : null, tenant.modules.includes("seguranca") ? "Nyx" : null].filter(Boolean).join(" + ");
  return {
    components: [
      card(suspension ? Colors.danger : signals.length > 0 ? Colors.warning : input.color, [
        text(`## 🏪 ${truncate(tenant.name, 60)} · \`${tenant.id}\``),
        text(
          facts([
            ["Dono", tenant.ownerDiscordId ? `<@${tenant.ownerDiscordId}> (${tenant.ownerDiscordId})` : "não definido"],
            ["Bots", modules || "—"],
            [
              "Planos",
              `Kex: ${planText(license.kex, tenant.modules.includes("loja"), now)} · Nyx: ${planText(license.nyx, tenant.modules.includes("seguranca"), now)}`,
            ],
          ]) + `\n${situation(tenant, suspension)}`,
        ),
        divider(),
        report
          ? text(`### 📊 Movimento\n${movementText(report)}`)
          : text(
              tenant.modules.includes("loja")
                ? "### 📊 Movimento\n⚠️ Não consegui ler o banco desta loja agora. Tente **Atualizar** em alguns minutos."
                : "### 📊 Movimento\nEste cliente tem só a Nyx: não há loja para conferir.",
            ),
        signals.length > 0 &&
          text(`### ⚠️ Sinais para conferir\n${signals.map((s) => `• ${s.text}`).join("\n")}`),
        report && text(truncate(productsText(report), 1500)),
        divider(),
        text(
          "-# Os sinais não são prova de golpe: confira os pedidos, peça prints e ouça o dono antes de agir. " +
            "Suspender só para pedidos novos: quem já pagou continua recebendo.",
        ),
        row(
          suspension
            ? button(CID.storeReinstate(tenant.id), "Reativar a loja", ButtonStyle.Success, "✅")
            : button(CID.storeSuspend(tenant.id), "Suspender vendas", ButtonStyle.Danger, "🚫"),
          button(CID.storeOpen(tenant.id), "Atualizar", ButtonStyle.Secondary, "🔄"),
          button(CID.storeList, "Lista de clientes", ButtonStyle.Secondary, "👥"),
        ),
      ]),
    ],
  };
}

/** Alerta no canal da equipe do Kernyx: sinais novos numa loja de cliente. */
export function storeAlertView(tenant: Pick<Tenant, "id" | "name">, signals: StoreSignal[]): View {
  return {
    components: [
      card(Colors.warning, [
        text(
          `## ⚠️ Sinais numa loja de cliente\n**${truncate(tenant.name, 60)}** (\`${tenant.id}\`)\n` +
            signals.map((s) => `• ${s.text}`).join("\n"),
        ),
        text("-# Não é prova de golpe e nada foi feito com a loja. Abra a ficha e confira antes de agir."),
        row(button(CID.storeOpen(tenant.id), "Abrir a ficha", ButtonStyle.Primary, "🏪")),
      ]),
    ],
  };
}

export function storeSuspendModal(tenant: Pick<Tenant, "id" | "name">): ModalBuilder {
  return new ModalBuilder()
    .setCustomId(CID.storeSuspendSubmit(tenant.id))
    .setTitle(truncate(`Suspender ${tenant.name}`, 45))
    .addLabelComponents(
      new LabelBuilder()
        .setLabel("Motivo (o dono e a equipe da loja veem)")
        .setDescription("Ex.: venda de contas e Nitro, proibida pela política. Sem dados de compradores.")
        .setTextInputComponent(
          new TextInputBuilder()
            .setCustomId(FIELD.suspensionReason)
            .setStyle(TextInputStyle.Paragraph)
            .setRequired(true)
            .setMinLength(SUSPENSION_REASON_MIN)
            .setMaxLength(SUSPENSION_REASON_MAX),
        ),
    );
}

/** Para o dono da loja, logo depois da suspensão. */
export function storeSuspendedDm(tenantName: string, reason: string): View {
  return {
    components: [
      card(Colors.danger, [
        withCharacter(`## 🚫 Sua loja foi suspensa\n**${truncate(tenantName, 80)}**`, "kex", "surpreso"),
        text(
          `A equipe do Kernyx suspendeu a sua loja.\n**Motivo:** ${truncate(reason, 300)}\n\n` +
            "**O que muda:** a loja não aceita pedidos novos e a Nyx mantém só a verificação. " +
            "Os pedidos já feitos continuam: quem já pagou continua recebendo.\n\n" +
            "Para explicar ou resolver, abra um ticket no servidor do Kernyx.",
        ),
        row(linkButton(KERNYX_SUPPORT_URL, "Falar com o Kernyx", "💬")),
      ]),
    ],
  };
}

/** Para o dono da loja, quando a suspensão acaba. */
export function storeReinstatedDm(tenantName: string): View {
  return {
    components: [
      card(Colors.success, [
        withCharacter(
          `## ✅ Sua loja voltou\n**${truncate(tenantName, 80)}** voltou a aceitar pedidos (em até um minuto). Obrigado por resolver com a gente!`,
          "kex",
          "joinha",
        ),
      ]),
    ],
  };
}
