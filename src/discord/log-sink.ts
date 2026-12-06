// Envia os eventos de auditoria para o canal de logs configurado.
import { MessageFlags, type Client } from "discord.js";
import { registerAuditSink } from "../modules/audit/audit.service.js";
import { AUDIT_LABELS, type RecordedAuditEvent } from "../modules/audit/audit.types.js";
import { getSettings } from "../modules/settings/settings.service.js";
import { discordTime, truncate } from "../utils/text.js";
import { Colors } from "./ui/theme.js";
import { card, text } from "./ui/v2.js";

function colorFor(event: RecordedAuditEvent): number {
  if (event.type === "error" || event.type === "order.failed" || event.type === "customer.blocked" || event.type === "backup.offsite_failed") {
    return Colors.danger;
  }
  if (event.type.startsWith("order.cancel") || event.type === "order.expired" || event.type === "order.refunded") return Colors.warning;
  if (event.type.startsWith("ticket.")) return Colors.pix;
  if (event.type === "verify.blocked" || event.type === "verify.failed" || event.type === "verify.locked") return Colors.warning;
  if (event.type.startsWith("order.") || event.type === "customer.unblocked") return Colors.success;
  return Colors.info;
}

/** Eventos que já ganham uma mensagem própria no canal (com botões para a equipe). */
const SKIPPED_EVENTS = new Set<string>([
  "order.payment_claimed",
  "ticket.closed",
  "review.created",
  "verify.passed",
  "cart_channel.opened",
  "cart_channel.closed",
  "order_channel.opened",
  "order_channel.closed",
  "dashboard.command",
  "activation.late",
  "activation.guild_informed",
]);

export function registerDiscordLogSink(client: Client): void {
  registerAuditSink(async (event) => {
    if (SKIPPED_EVENTS.has(event.type)) return;
    const { logChannelId } = await getSettings();
    if (!logChannelId || !client.isReady()) return;

    const channel = await client.channels.fetch(logChannelId).catch(() => null);
    if (!channel?.isSendable()) return;

    const actor = !event.actorId || event.actorId === "system" ? "🤖 Sistema" : `<@${event.actorId}>`;
    const target = event.targetType && event.targetId ? ` · ${event.targetType} \`${event.targetId}\`` : "";
    await channel.send({
      components: [
        card(colorFor(event), [
          text(`**${AUDIT_LABELS[event.type]}**\n${truncate(event.summary, 1800)}`),
          text(`-# ${actor} · ${discordTime(event.createdAt, "f")}${target}`),
        ]),
      ],
      flags: MessageFlags.IsComponentsV2,
      allowedMentions: { parse: [] },
    });
  });
}
