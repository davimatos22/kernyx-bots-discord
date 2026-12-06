// Conversa dos tickets fechados guardada para o painel: o fechamento guarda o texto, ela vale 90 dias e
// a limpeza apaga só as vencidas (é dado pessoal de quem comprou).
import { ChannelType } from "discord.js";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { env } from "../../src/config/env.js";
import { prisma } from "../../src/database/client.js";
import { closeTicket } from "../../src/discord/tickets.js";
import { logger } from "../../src/lib/logger.js";
import { clearSettingsCache } from "../../src/modules/settings/settings.service.js";
import { getTicketTranscript, purgeExpiredTranscripts, saveTicketTranscript, TRANSCRIPT_KEEP_DAYS } from "../../src/modules/tickets/transcript.service.js";
import { FakeDiscord } from "../fixtures/fake-discord.js";
import { hasDatabase, resetDatabase } from "./helpers.js";

const DAY_MS = 86_400_000;

describe.skipIf(!hasDatabase)("conversa dos tickets fechados", () => {
  let fake: FakeDiscord;

  beforeAll(() => {
    vi.spyOn(logger, "warn").mockImplementation((() => undefined) as never);
  });
  beforeEach(async () => {
    await resetDatabase();
    clearSettingsCache();
    fake = new FakeDiscord({ guildId: env.DISCORD_GUILD_ID, botId: env.DISCORD_CLIENT_ID });
    fake.createClient();
  });
  afterAll(async () => {
    vi.restoreAllMocks();
    await resetDatabase();
    await prisma.$disconnect();
  });

  async function ticketWithChat() {
    const user = await prisma.user.create({ data: { discordId: fake.customerId, username: "cliente" } });
    const channel = fake.addChannel({ name: "ticket-0001-cliente", type: ChannelType.GuildText });
    const ticket = await prisma.ticket.create({ data: { userId: user.id, reason: "payment", channelId: channel.id as string } });
    for (const [i, content] of ["Paguei e não chegou", "Já vou conferir"].entries()) {
      const id = `150000000000000${String(100 + i)}`;
      fake.messages.set(id, {
        id,
        channel_id: channel.id as string,
        author: fake.users.get(i === 0 ? fake.customerId : fake.staffId)!,
        content,
        components: [],
        embeds: [],
        flags: 0,
        attachments: [],
      } as never);
    }
    return ticket;
  }

  it("fechar o ticket guarda a conversa por 90 dias", async () => {
    const ticket = await ticketWithChat();
    await closeTicket(fake.client, ticket.id, fake.staffId);
    const saved = await getTicketTranscript(ticket.id);
    expect(saved).not.toBeNull();
    expect(saved!.content).toContain("Paguei e não chegou");
    expect(saved!.content).toContain("Já vou conferir");
    expect(saved!.messages).toBe(2);
    const days = (saved!.expiresAt.getTime() - saved!.createdAt.getTime()) / DAY_MS;
    expect(Math.round(days)).toBe(TRANSCRIPT_KEEP_DAYS);
  });

  it("a limpeza apaga só as vencidas, e uma vencida não aparece mais", async () => {
    const a = await ticketWithChat();
    const user = await prisma.user.findFirstOrThrow();
    const b = await prisma.ticket.create({ data: { userId: user.id, reason: "other" } });
    const old = new Date(Date.now() - (TRANSCRIPT_KEEP_DAYS + 1) * DAY_MS);
    await saveTicketTranscript(a.id, "conversa antiga", 1, old);
    await saveTicketTranscript(b.id, "conversa nova", 1);
    expect(await getTicketTranscript(a.id)).toBeNull();
    expect(await purgeExpiredTranscripts()).toBe(1);
    expect(await prisma.ticketTranscript.count()).toBe(1);
    expect((await getTicketTranscript(b.id))?.content).toBe("conversa nova");
  });
});
