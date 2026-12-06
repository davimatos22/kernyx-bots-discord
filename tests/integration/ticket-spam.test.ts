// Abrir e fechar tickets sem parar marcava a equipe toda vez: depois de fechar, a pessoa espera
// alguns minutos para abrir outro.
import { ChannelType } from "discord.js";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { env } from "../../src/config/env.js";
import { prisma } from "../../src/database/client.js";
import { openTicket } from "../../src/discord/tickets.js";
import { clearSettingsCache, updateSettings } from "../../src/modules/settings/settings.service.js";
import { FakeDiscord } from "../fixtures/fake-discord.js";
import { hasDatabase, resetDatabase } from "./helpers.js";

describe.skipIf(!hasDatabase)("tickets em sequência", () => {
  let fake: FakeDiscord;

  beforeEach(async () => {
    await resetDatabase();
    clearSettingsCache();
    fake = new FakeDiscord({ guildId: env.DISCORD_GUILD_ID, botId: env.DISCORD_CLIENT_ID });
    fake.createClient();
    const category = fake.addChannel({ name: "Tickets", type: ChannelType.GuildCategory });
    fake.client.actions.ChannelCreate.handle(category as never);
    await updateSettings({ ticketCategoryId: category.id as string, supportRoleId: fake.staffRoleId }, "teste");
  });
  afterAll(async () => {
    await resetDatabase();
    await prisma.$disconnect();
  });

  async function closedTicketMinutesAgo(minutes: number) {
    const user = await prisma.user.create({ data: { discordId: fake.customerId, username: "cliente" } });
    await prisma.ticket.create({
      data: { userId: user.id, reason: "other", status: "CLOSED", createdAt: new Date(Date.now() - (minutes + 1) * 60_000), closedAt: new Date(Date.now() - minutes * 60_000) },
    });
  }

  const customer = () => ({ discordId: fake.customerId, username: "cliente" });

  it("acabou de fechar um ticket: espera uns minutos para abrir outro", async () => {
    await closedTicketMinutesAgo(1);
    await expect(openTicket(fake.guild, customer(), { reason: "other", description: null, orderId: null })).rejects.toThrow(/Espera uns minutos/);
  });

  it("depois de alguns minutos, abre normalmente", async () => {
    await closedTicketMinutesAgo(10);
    const { ticket } = await openTicket(fake.guild, customer(), { reason: "other", description: null, orderId: null });
    expect(ticket.status).toBe("OPEN");
  });
});
