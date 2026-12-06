// Sorteios no Discord: publica, atualiza a contagem, encerra e anuncia os ganhadores.
import { MessageFlags, type ButtonInteraction, type Client } from "discord.js";
import { logger } from "../lib/logger.js";
import { audit } from "../modules/audit/audit.service.js";
import { AuditType } from "../modules/audit/audit.types.js";
import {
  countEntries,
  createGiveaway,
  finishGiveaway,
  getGiveaway,
  listDueGiveaways,
  rerollGiveaway,
  setGiveawayMessage,
  toggleEntry,
  type Giveaway,
} from "../modules/giveaways/giveaway.service.js";
import { getSettings } from "../modules/settings/settings.service.js";
import { viewPayload } from "./respond.js";
import { getWritableChannel } from "./store-panel.js";
import type { ComponentHandler } from "./types.js";
import { messageView } from "./ui/common.js";
import { giveawayResultView, giveawayView } from "./ui/giveaway.ui.js";
import { hexToColor } from "./ui/theme.js";

async function color(): Promise<number> {
  return hexToColor((await getSettings()).storeColor);
}

export async function startGiveaway(
  client: Client,
  input: { channelId: string; prize: string; winnersCount: number; minutes: number; customersOnly: boolean; createdBy: string },
): Promise<{ url: string; giveaway: Giveaway }> {
  const channel = await getWritableChannel(client, input.channelId);
  const giveaway = await createGiveaway(input);
  const view = giveawayView(giveaway, 0, await color());
  const message = await channel.send({ components: view.components, flags: MessageFlags.IsComponentsV2, allowedMentions: { parse: [] } });
  await setGiveawayMessage(giveaway.id, message.id);
  await audit({
    type: AuditType.GiveawayStarted,
    actorId: input.createdBy,
    targetType: "giveaway",
    targetId: giveaway.id,
    summary: `Sorteio "${giveaway.prize}" começou em <#${input.channelId}> (${input.winnersCount} ganhador(es)).`,
  });
  return { url: message.url, giveaway };
}

/** Atualiza a mensagem do sorteio (contagem de participantes ou resultado). */
async function refreshMessage(client: Client, giveawayId: string): Promise<void> {
  const giveaway = await getGiveaway(giveawayId);
  if (!giveaway?.messageId) return;
  const channel = await client.channels.fetch(giveaway.channelId).catch(() => null);
  if (!channel?.isTextBased() || channel.isDMBased()) return;
  const view = giveawayView(giveaway, await countEntries(giveaway.id), await color());
  await channel.messages.edit(giveaway.messageId, viewPayload(view)).catch((err: unknown) => logger.warn({ err }, "Não consegui atualizar o sorteio."));
}

/** Num sorteio movimentado, a contagem é atualizada no máximo a cada 5 segundos. */
const pendingRefresh = new Map<string, NodeJS.Timeout>();
function scheduleRefresh(client: Client, giveawayId: string): void {
  if (pendingRefresh.has(giveawayId)) return;
  const timer = setTimeout(() => {
    pendingRefresh.delete(giveawayId);
    void refreshMessage(client, giveawayId);
  }, 5_000);
  timer.unref();
  pendingRefresh.set(giveawayId, timer);
}

/** Botão "Participar" (entra ou sai). */
export const giveawayJoin: ComponentHandler<ButtonInteraction> = async (i, [giveawayId = ""]) => {
  const { joined, entries } = await toggleEntry(giveawayId, i.user.id);
  const view = messageView(
    "success",
    joined ? `🎁 Você está participando! Agora são ${entries} participante(s). Boa sorte!` : "Você saiu do sorteio.",
  );
  await i.reply({ components: view.components, flags: MessageFlags.IsComponentsV2 | MessageFlags.Ephemeral });
  scheduleRefresh(i.client, giveawayId);
};

/** Encerra e anuncia (pelo comando ou quando o tempo acaba). */
export async function endGiveaway(client: Client, giveawayId: string): Promise<string[] | null> {
  const result = await finishGiveaway(giveawayId);
  if (!result) return null;
  await refreshMessage(client, giveawayId);
  const channel = await client.channels.fetch(result.giveaway.channelId).catch(() => null);
  if (channel?.isSendable()) {
    const view = giveawayResultView(result.giveaway, result.winners);
    await channel
      .send({
        components: view.components,
        flags: MessageFlags.IsComponentsV2,
        allowedMentions: { users: result.winners },
        ...(result.giveaway.messageId ? { reply: { messageReference: result.giveaway.messageId, failIfNotExists: false } } : {}),
      })
      .catch(() => undefined);
  }
  await audit({
    type: AuditType.GiveawayEnded,
    actorId: "system",
    targetType: "giveaway",
    targetId: giveawayId,
    summary: `Sorteio "${result.giveaway.prize}" acabou com ${result.entries} participante(s). Ganhador(es): ${
      result.winners.map((id) => `<@${id}>`).join(", ") || "nenhum"
    }.`,
  });
  return result.winners;
}

export async function rerollAndAnnounce(client: Client, giveawayId: string, count: number): Promise<string[]> {
  const { giveaway, winners } = await rerollGiveaway(giveawayId, count);
  await refreshMessage(client, giveawayId);
  const channel = await client.channels.fetch(giveaway.channelId).catch(() => null);
  if (channel?.isSendable()) {
    const view = giveawayResultView(giveaway, winners, true);
    await channel.send({ components: view.components, flags: MessageFlags.IsComponentsV2, allowedMentions: { users: winners } }).catch(() => undefined);
  }
  return winners;
}

/** Tarefa periódica: encerra os sorteios cujo tempo acabou. */
export async function endDueGiveaways(client: Client): Promise<void> {
  for (const giveaway of await listDueGiveaways()) await endGiveaway(client, giveaway.id);
}
