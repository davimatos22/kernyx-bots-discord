// Discord instável (erro 500, rede caindo, bot reiniciando): o bot NÃO pode achar que um canal, uma
// mensagem ou um membro "sumiu" só porque a busca falhou. Só "não existe" quando o Discord responde que
// não existe (canal/mensagem/membro desconhecido). Antes, uma falha passageira fazia o bot esquecer canais
// de carrinho (que ficavam abandonados no servidor) e marcar cargos VIP vencidos como tirados sem tirar.
import { ChannelType } from "discord.js";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { env } from "../../src/config/env.js";
import { prisma } from "../../src/database/client.js";
import { checkCartChannels, ensureCartChannel, loadCartChannels } from "../../src/discord/cart-channels.js";
import { processRoleExpirations, runRoleGrantJobs } from "../../src/discord/role-grants.js";
import { publishVerifyPanel } from "../../src/discord/security.js";
import { publishStorePanel } from "../../src/discord/store-panel.js";
import { findLiveTicket, sweepClosedTicketChannels } from "../../src/discord/tickets.js";
import { logger } from "../../src/lib/logger.js";
import { saveCartChannel } from "../../src/modules/cart-channels/cart-channel.service.js";
import { AuditType } from "../../src/modules/audit/audit.types.js";
import { clearSettingsCache, updateSettings } from "../../src/modules/settings/settings.service.js";
import { FakeDiscord } from "../fixtures/fake-discord.js";
import { createCategory, createProduct, hasDatabase, resetDatabase } from "./helpers.js";

describe.skipIf(!hasDatabase)("Discord instável: falha passageira não é \"apagado\"", () => {
  let fake: FakeDiscord;

  beforeAll(() => {
    vi.spyOn(logger, "warn").mockImplementation((() => undefined) as never);
  });
  beforeEach(async () => {
    await resetDatabase();
    clearSettingsCache();
    fake = new FakeDiscord({ guildId: env.DISCORD_GUILD_ID, botId: env.DISCORD_CLIENT_ID });
    fake.createClient();
    await loadCartChannels();
  });
  afterAll(async () => {
    vi.restoreAllMocks();
    await resetDatabase();
    await prisma.$disconnect();
  });

  const customer = () => ({ discordId: fake.customerId, username: "cliente" });
  /** Discord respondendo erro 500 em tudo que busca esse canal. */
  const outage = (channelId: string) => fake.failures.push({ method: "GET", path: new RegExp(`^/channels/${channelId}$`), status: 500 });

  async function cartChannel(): Promise<string> {
    const category = fake.addChannel({ name: "Carrinhos", type: ChannelType.GuildCategory });
    fake.client.actions.ChannelCreate.handle(category as never);
    await updateSettings({ cartCategoryId: category.id as string }, "teste");
    const channel = fake.addChannel({ name: "carrinho-cliente", type: ChannelType.GuildText, parent_id: category.id });
    await saveCartChannel(fake.customerId, channel.id as string);
    await loadCartChannels();
    return channel.id as string;
  }

  it("carrinho: a conferência periódica não esquece o canal quando o Discord falha", async () => {
    const channelId = await cartChannel();
    outage(channelId);
    await checkCartChannels(fake.client);
    expect(await prisma.cartChannel.findUnique({ where: { channelId } })).not.toBeNull();
  });

  it("carrinho: canal que está fechando não é esquecido sem ser apagado", async () => {
    const channelId = await cartChannel();
    await prisma.cartChannel.update({ where: { channelId }, data: { closedAt: new Date(Date.now() - 60 * 60_000) } });
    outage(channelId);
    await checkCartChannels(fake.client);
    expect(fake.channels.has(channelId)).toBe(true);
    expect(await prisma.cartChannel.findUnique({ where: { channelId } })).not.toBeNull();
  });

  it("carrinho: comprando de novo com o Discord falhando, não abre um segundo canal", async () => {
    const channelId = await cartChannel();
    outage(channelId);
    const before = fake.textChannels().length;
    await expect(ensureCartChannel(fake.guild, customer())).rejects.toThrow(/tente de novo/i);
    expect(fake.textChannels().length).toBe(before);
    expect((await prisma.cartChannel.findUnique({ where: { channelId } }))?.discordId).toBe(fake.customerId);
  });

  it("carrinho: o bot perdeu o acesso ao canal (não é falha passageira): avisa a equipe e não abre outro", async () => {
    const channelId = await cartChannel();
    fake.failures.push({ method: "GET", path: new RegExp(`^/channels/${channelId}$`), status: 403, code: 50001 });
    const before = fake.textChannels().length;
    await expect(ensureCartChannel(fake.guild, customer())).rejects.toThrow(/equipe já foi avisada/i);
    expect(fake.textChannels().length).toBe(before);
    expect(await prisma.auditLog.findFirst({ where: { type: AuditType.Error, targetId: "access" } })).not.toBeNull();
  });

  it("carrinho: canal apagado de verdade (o Discord diz que não existe) é esquecido", async () => {
    const channelId = await cartChannel();
    fake.channels.delete(channelId);
    fake.client.channels.cache.delete(channelId);
    await checkCartChannels(fake.client);
    expect(await prisma.cartChannel.findUnique({ where: { channelId } })).toBeNull();
  });

  async function expiredVip() {
    const category = await createCategory();
    const product = await createProduct({ categoryId: category.id, deliveryType: "ROLE", stockMode: "UNLIMITED" });
    const user = await prisma.user.create({ data: { discordId: fake.customerId, username: "cliente" } });
    fake.members.get(fake.customerId)!.roles = [fake.planRoleId];
    fake.client.actions.GuildMemberUpdate.handle({ ...fake.members.get(fake.customerId), guild_id: fake.guildId } as never, { id: 0, status: 0 } as never);
    // Sem o membro no cache (como no bot de verdade sem a intent de membros): a busca vai na API.
    fake.guild.members.cache.delete(fake.customerId);
    return prisma.roleGrant.create({
      data: { userId: user.id, roleId: fake.planRoleId, productId: product.id, expiresAt: new Date(Date.now() - 60_000), appliedAt: new Date(Date.now() - 30 * 86_400_000) },
    });
  }

  it("cargo VIP vencido: com o Discord falhando, não marca como tirado (tenta de novo depois)", async () => {
    const grant = await expiredVip();
    fake.failures.push({ method: "GET", path: new RegExp(`^/guilds/\\d+/members/${fake.customerId}$`), status: 500, times: 1 });
    await processRoleExpirations(fake.client);
    expect((await prisma.roleGrant.findUniqueOrThrow({ where: { id: grant.id } })).removedAt).toBeNull();
    expect(fake.members.get(fake.customerId)!.roles).toContain(fake.planRoleId);

    // Na rodada seguinte, com o Discord normal, o cargo sai de verdade.
    await processRoleExpirations(fake.client);
    expect((await prisma.roleGrant.findUniqueOrThrow({ where: { id: grant.id } })).removedAt).not.toBeNull();
    expect(fake.members.get(fake.customerId)!.roles).not.toContain(fake.planRoleId);
  });

  it("cargo VIP vencido de quem saiu do servidor: marca como tirado", async () => {
    const grant = await expiredVip();
    fake.members.delete(fake.customerId);
    await processRoleExpirations(fake.client);
    expect((await prisma.roleGrant.findUniqueOrThrow({ where: { id: grant.id } })).removedAt).not.toBeNull();
  });

  async function openTicketRecord(): Promise<{ ticketId: string; channelId: string }> {
    const user = await prisma.user.create({ data: { discordId: fake.customerId, username: "cliente" } });
    const channel = fake.addChannel({ name: "ticket-0001-cliente", type: ChannelType.GuildText });
    const ticket = await prisma.ticket.create({ data: { userId: user.id, reason: "Dúvida", channelId: channel.id as string } });
    return { ticketId: ticket.id, channelId: channel.id as string };
  }

  it("ticket aberto: com o Discord falhando, não fecha o ticket nem deixa abrir outro", async () => {
    const { ticketId, channelId } = await openTicketRecord();
    outage(channelId);
    await expect(findLiveTicket(fake.guild, fake.customerId)).rejects.toThrow(/tente de novo/i);
    expect((await prisma.ticket.findUniqueOrThrow({ where: { id: ticketId } })).status).toBe("OPEN");
  });

  it("ticket aberto: o bot perdeu o acesso ao canal: avisa a equipe e não abre outro", async () => {
    const { ticketId, channelId } = await openTicketRecord();
    fake.failures.push({ method: "GET", path: new RegExp(`^/channels/${channelId}$`), status: 403, code: 50001 });
    await expect(findLiveTicket(fake.guild, fake.customerId)).rejects.toThrow(/equipe já foi avisada/i);
    expect((await prisma.ticket.findUniqueOrThrow({ where: { id: ticketId } })).status).toBe("OPEN");
    expect(await prisma.auditLog.findFirst({ where: { type: AuditType.Error, targetId: "access" } })).not.toBeNull();
  });

  it("ticket fechado: com o Discord falhando, não esquece o canal sem apagar", async () => {
    const { ticketId, channelId } = await openTicketRecord();
    await prisma.ticket.update({ where: { id: ticketId }, data: { status: "CLOSED", closedAt: new Date(Date.now() - 60 * 60_000) } });
    outage(channelId);
    await sweepClosedTicketChannels(fake.client);
    expect(fake.channels.has(channelId)).toBe(true);
    expect((await prisma.ticket.findUniqueOrThrow({ where: { id: ticketId } })).channelId).toBe(channelId);
  });

  /** Painel já publicado no canal, com o Discord falhando ao buscar a mensagem dele. */
  async function panelWithOutage(setting: "storePanelMessageId" | "verifyPanelMessageId") {
    const channel = fake.channelByName("geral")!;
    const message = { id: "1500000000000000001", channel_id: channel.id as string, author: fake.users.get(fake.botId)!, content: "", components: [], embeds: [], flags: 32768, attachments: [] };
    fake.messages.set(message.id, message as never);
    await updateSettings(
      setting === "storePanelMessageId"
        ? { storeChannelId: channel.id as string, storePanelMessageId: message.id }
        : { verifyChannelId: channel.id as string, verifyPanelMessageId: message.id },
      "teste",
    );
    fake.failures.push({ method: "GET", path: new RegExp(`/messages/${message.id}$`), status: 500 });
    return fake.messages.size;
  }

  it("painel da loja: com o Discord falhando, não publica um segundo painel", async () => {
    const before = await panelWithOutage("storePanelMessageId");
    await expect(publishStorePanel(fake.client, fake.ownerId)).rejects.toThrow(/tente de novo/i);
    expect(fake.messages.size).toBe(before);
  });

  it("painel de verificação: com o Discord falhando, não publica um segundo painel", async () => {
    const before = await panelWithOutage("verifyPanelMessageId");
    await expect(publishVerifyPanel(fake.client, fake.ownerId)).rejects.toThrow(/tente de novo/i);
    expect(fake.messages.size).toBe(before);
  });


  /** VIP pago e já dado, válido por mais 20 dias. */
  async function activeVip(joinedDaysAgo: number) {
    const category = await createCategory();
    const product = await createProduct({ categoryId: category.id, deliveryType: "ROLE", stockMode: "UNLIMITED" });
    const user = await prisma.user.create({ data: { discordId: fake.customerId, username: "cliente" } });
    const member = fake.members.get(fake.customerId)!;
    member.roles = [];
    member.joined_at = new Date(Date.now() - joinedDaysAgo * 86_400_000).toISOString();
    fake.guild.members.cache.delete(fake.customerId);
    return prisma.roleGrant.create({
      data: { userId: user.id, roleId: fake.planRoleId, productId: product.id, expiresAt: new Date(Date.now() + 20 * 86_400_000), appliedAt: new Date(Date.now() - 10 * 86_400_000) },
    });
  }

  it("VIP pago: quem saiu e voltou ao servidor recebe o cargo de volta", async () => {
    await activeVip(0); // entrou de novo agora, depois de ter recebido o cargo
    await runRoleGrantJobs(fake.client);
    expect(fake.members.get(fake.customerId)!.roles).toContain(fake.planRoleId);
  });

  it("VIP pago: cargo tirado pela equipe (sem sair do servidor) não volta sozinho", async () => {
    await activeVip(30); // está no servidor desde antes da compra
    await runRoleGrantJobs(fake.client);
    expect(fake.members.get(fake.customerId)!.roles).not.toContain(fake.planRoleId);
  });

  it("VIP pago: voltou já com o cargo (outro bot devolveu) e depois a equipe tirou: não volta sozinho", async () => {
    const grant = await activeVip(0);
    fake.members.get(fake.customerId)!.roles = [fake.planRoleId]; // outro bot devolveu os cargos na volta
    await runRoleGrantJobs(fake.client);
    expect((await prisma.roleGrant.findUniqueOrThrow({ where: { id: grant.id } })).appliedAt!.getTime()).toBeGreaterThan(Date.now() - 60_000);
    fake.members.get(fake.customerId)!.roles = []; // a equipe tirou o cargo, sem a pessoa sair
    await runRoleGrantJobs(fake.client);
    expect(fake.members.get(fake.customerId)!.roles).not.toContain(fake.planRoleId);
  });

});
