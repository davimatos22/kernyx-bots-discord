// Ficha do cliente para a equipe.
import { ButtonStyle, StringSelectMenuBuilder } from "discord.js";
import type { CustomerProfile } from "../../modules/customers/customer.service.js";
import { ORDER_STATUS_LABELS } from "../../modules/orders/order-status.js";
import { formatRating } from "../../modules/reviews/review.service.js";
import { formatBRL } from "../../utils/money.js";
import { discordTime, truncate } from "../../utils/text.js";
import { CID } from "../custom-ids.js";
import type { View } from "../types.js";
import { Colors } from "./theme.js";
import { button, card, divider, facts, row, section, text } from "./v2.js";

export function customerProfileView(profile: CustomerProfile, info: { username: string; avatarUrl: string | null }): View {
  const blocked = profile.user?.blockedAt ?? null;
  const header =
    `## 👤 ${info.username}\n<@${profile.discordId}>` +
    (profile.firstOrderAt ? ` · cliente desde ${discordTime(profile.firstOrderAt, "d")}` : " · ainda não comprou");

  const select =
    profile.recentOrders.length > 0
      ? new StringSelectMenuBuilder()
          .setCustomId(CID.customerOrderSelect)
          .setPlaceholder("👉 Abrir um pedido do cliente")
          .addOptions(
            profile.recentOrders.map((o) => ({
              label: `${o.code} · ${formatBRL(o.totalCents)}`,
              value: o.id,
              description: truncate(`${ORDER_STATUS_LABELS[o.status]} · ${o.createdAt.toLocaleDateString("pt-BR")}`, 100),
            })),
          )
      : null;

  return {
    components: [
      card(blocked ? Colors.danger : Colors.info, [
        info.avatarUrl ? section(header, { thumbnail: info.avatarUrl }) : text(header),
        blocked &&
          text(
            `### 🚫 Cliente bloqueado\n${discordTime(blocked, "R")}${profile.user?.blockedBy ? ` por <@${profile.user.blockedBy}>` : ""}` +
              (profile.user?.blockedReason ? `\nMotivo: ${truncate(profile.user.blockedReason, 300)}` : ""),
          ),
        divider(),
        text(
          facts([
            ["💰 Total gasto", `**${formatBRL(profile.totalSpentCents)}**`],
            ["🧾 Pedidos pagos", String(profile.paidOrders)],
            ["⏳ Em aberto", String(profile.openOrders)],
            ["🚫 Cancelados/expirados/recusados", String(profile.lostOrders)],
            profile.refundedOrders > 0 && ["↩️ Reembolsados", String(profile.refundedOrders)],
            ["🎫 Tickets", `${profile.openTickets} aberto(s) · ${profile.totalTickets} no total`],
            [
              "⭐ Avaliações",
              profile.reviews.count > 0 && profile.reviews.average !== null
                ? `${profile.reviews.count} · média ${formatRating(profile.reviews.average)}`
                : "nenhuma",
            ],
            profile.lastOrderAt && ["Último pedido", discordTime(profile.lastOrderAt, "R")],
          ]),
        ),
        profile.recentOrders.length > 0 &&
          text(
            "### Últimos pedidos\n" +
              profile.recentOrders
                .slice(0, 5)
                .map((o) => `\`${o.code}\` · ${ORDER_STATUS_LABELS[o.status]} · ${formatBRL(o.totalCents)} · ${discordTime(o.createdAt, "d")}`)
                .join("\n"),
          ),
        select && row(select),
        row(
          blocked
            ? button(CID.customerUnblock(profile.discordId), "Desbloquear", ButtonStyle.Success, "✅")
            : button(CID.customerBlock(profile.discordId), "Bloquear compras", ButtonStyle.Danger, "🚫"),
        ),
        text("-# Cliente bloqueado continua vendo a loja e abrindo tickets, mas não finaliza compras."),
      ]),
    ],
  };
}
