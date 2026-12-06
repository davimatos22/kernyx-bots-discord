// Central do Kernyx: os clientes e o plano de cada um (/config clientes).
import { StringSelectMenuBuilder } from "discord.js";
import type { TenantLicense } from "../../modules/licenses/license-sync.service.js";
import type { TenantPayments } from "../../modules/tenants/tenant-overview.js";
import type { Tenant } from "../../modules/tenants/tenant-registry.js";
import type { TenantSuspension } from "../../modules/tenants/tenant-suspension.js";
import { discordTime, truncate } from "../../utils/text.js";
import { CID } from "../custom-ids.js";
import type { View } from "../types.js";
import { withCharacter } from "./characters.js";
import { card, divider, row, text } from "./v2.js";

export function planText(value: Date | null | undefined, contracted: boolean, now: Date): string {
  if (!contracted) return "—";
  if (value === undefined) return "⛔ sem plano";
  if (value === null) return "🟢 sem prazo";
  return value > now ? `🟢 até ${discordTime(value, "d")}` : `🔴 venceu ${discordTime(value, "R")}`;
}

function paymentsText(payments: TenantPayments | null | undefined): string | null {
  if (!payments) return null;
  const account = payments.accountName ? ` ${truncate(payments.accountName, 30)}` : "";
  const status: Record<TenantPayments["state"], string> = {
    not_configured: "",
    not_connected: "",
    connected: `🟢${account}`,
    error: `🟡${account} com erro`,
    expired: `🔴${account} autorização vencida`,
    revoked: `🔴${account} autorização revogada`,
  };
  if (payments.mode === "mercado_pago") return `Recebe: Mercado Pago ${status[payments.state] || "⛔ sem conta"}`;
  return `Recebe: PIX manual${status[payments.state] ? ` · Mercado Pago conectado ${status[payments.state]}` : ""}`;
}

export function tenantsView(input: {
  color: number;
  tenants: { tenant: Tenant; license: TenantLicense; payments?: TenantPayments | null }[];
  rolesConfigured: boolean;
  /** Lojas suspensas pela equipe do Kernyx. */
  suspensions?: Map<string, TenantSuspension>;
}): View {
  const now = new Date();
  const suspensions = input.suspensions ?? new Map<string, TenantSuspension>();
  const lines = input.tenants.map(({ tenant, license, payments }) => {
    const owner = tenant.ownerDiscordId ? `<@${tenant.ownerDiscordId}>` : "sem dono (use npm run cliente -- licenca)";
    const receives = paymentsText(payments);
    return (
      `**${truncate(tenant.name, 40)}** \`${tenant.id}\`${tenant.active ? "" : " · ⏸️ pausado"}${suspensions.has(tenant.id) ? " · 🚫 suspensa" : ""}\n` +
      `Dono: ${owner} · Kex: ${planText(license.kex, tenant.modules.includes("loja"), now)} · Nyx: ${planText(license.nyx, tenant.modules.includes("seguranca"), now)}` +
      (tenant.trialUntil && tenant.trialUntil > now ? ` · 🎁 teste até ${discordTime(tenant.trialUntil, "d")}` : "") +
      (receives ? `\n${receives}` : "")
    );
  });
  // Uma mensagem do Discord cabe até 4000 caracteres: mostra os que couberem e conta o resto.
  const shown: string[] = [];
  let size = 0;
  for (const line of lines) {
    if (size + line.length > 2400) break;
    shown.push(line);
    size += line.length + 2;
  }
  const hidden = lines.length - shown.length;
  return {
    components: [
      card(input.color, [
        withCharacter(
          "## 👥 Clientes do Kernyx\nO plano de cada cliente vem das compras confirmadas na sua loja (cargos dos planos) e do teste grátis. " +
            "A central confere a cada 5 minutos e o bot do cliente obedece sozinho.",
          "kex",
          "pensando",
        ),
        divider(),
        text(
          shown.length > 0
            ? shown.join("\n\n") + (hidden > 0 ? `\n\n-# … e mais ${hidden} cliente(s). Veja todos com \`npm run cliente -- lista\`.` : "")
            : "Nenhum cliente ainda. Crie com `npm run cliente -- novo` (com --dono e --teste).",
        ),
        !input.rolesConfigured && text("⚠️ Escolha os cargos dos planos com **/config licencas**: sem eles, só o teste grátis conta."),
        text("-# Pedidos já feitos continuam funcionando quando o plano vence; a loja do cliente só não aceita pedidos novos."),
        input.tenants.length > 0 &&
          row(
            new StringSelectMenuBuilder()
              .setCustomId(CID.storeSelect)
              .setPlaceholder("🏪 Abrir a ficha de uma loja (denúncias e sinais)")
              .addOptions(
                input.tenants.slice(0, 25).map(({ tenant }) => ({
                  label: truncate(tenant.name, 100),
                  value: tenant.id,
                  description: truncate(`${tenant.id}${suspensions.has(tenant.id) ? " · suspensa" : tenant.active ? "" : " · pausado"}`, 100),
                  emoji: suspensions.has(tenant.id) ? "🚫" : "🏪",
                })),
              ),
          ),
      ]),
    ],
  };
}
