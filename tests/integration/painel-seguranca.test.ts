// Painel, Fase 6: segurança (Nyx) e a conversa dos tickets fechados. Segurança só para admin e só em loja
// com a Nyx; o formulário manda só o que mudou; a conversa aparece para a equipe enquanto vale (90 dias).
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { prisma } from "../../src/database/client.js";
import type { PrismaClient } from "../../src/generated/prisma/client.js";
import type { GuildDirectory } from "../../src/painel/guild-directory.js";
import { hasDatabase, resetDatabase } from "./helpers.js";
import { csrfFrom, fakeAccess, fakeOAuth, loginAs, type Painel, postForm, prepareClientStore, startPainel } from "./painel-helpers.js";

const ANA = { id: "300000000000000101", username: "Ana" };
const BIA = { id: "300000000000000102", username: "Bia" };
const REGISTRO = "400000000000000020";

const directory: GuildDirectory = {
  lookup: async () => ({ roles: [], channels: [{ id: REGISTRO, name: "registro", kind: "text", parent: "Equipe" }] }),
};

describe.skipIf(!hasDatabase)("painel: segurança e conversa dos tickets", () => {
  let lojab: PrismaClient;
  const painels: Painel[] = [];

  async function as(user: typeof ANA) {
    const painel = await startPainel({
      oauth: fakeOAuth(user),
      access: fakeAccess({ [`${ANA.id}:kernyx`]: "admin", [`${BIA.id}:kernyx`]: "staff", [`${ANA.id}:lojab`]: "admin" }),
      directory,
    });
    painels.push(painel);
    const cookie = await loginAs(painel);
    const csrf = await csrfFrom(painel, cookie);
    const act = (fields: Record<string, string>) => postForm(painel, "/loja/kernyx/acao", cookie, { _csrf: csrf, chave: `c-${Math.random().toString(36).slice(2)}`, ...fields });
    const get = (path: string) => fetch(`${painel.base}${path}`, { headers: { cookie } });
    return { act, get };
  }

  beforeAll(async () => {
    ({ db: lojab } = await prepareClientStore("lojab"));
  }, 120_000);
  beforeEach(async () => {
    await resetDatabase();
    await resetDatabase(lojab);
  });
  afterAll(async () => {
    for (const p of painels) await p.close();
    await resetDatabase(lojab);
    await lojab.$disconnect();
    await resetDatabase();
    await prisma.$disconnect();
  });

  it("segurança: admin vê a moderação e as configurações; equipe não; loja sem Nyx não tem a página", async () => {
    await prisma.modAction.create({ data: { targetId: "200000000000000901", targetName: "spammer", moderatorId: "system", type: "AUTOMOD", reason: "golpe" } });
    const ana = await as(ANA);
    const page = await (await ana.get("/loja/kernyx/seguranca")).text();
    expect(page).toContain("spammer");
    expect(page).toContain("Salvar segurança");
    expect((await ana.get("/loja/lojab/seguranca")).status).toBe(404);
    const bia = await as(BIA);
    expect((await bia.get("/loja/kernyx/seguranca")).status).toBe(403);
    expect((await bia.act({ tipo: "security.settings", automodEnabled: "sim" })).status).toBe(403);
  });

  it("o formulário manda só o que mudou (para a Nyx executar)", async () => {
    const ana = await as(ANA);
    const fields = {
      tipo: "security.settings",
      verifyMinAccountDays: "7",
      verifyRaidLimit: "15",
      welcomeChannelId: "",
      welcomeGeneralChannelId: "",
      welcomeLeave: "sim",
      welcomeMessage: "",
      serverLogChannelId: REGISTRO,
      antinukeEnabled: "nao",
      antinukeLimit: "3",
      automodEnabled: "sim",
      automodLinks: "invites",
      automodScam: "sim",
      automodSpam: "sim",
      automodMentionLimit: "5",
      automodTimeoutMinutes: "10",
      modWarnLimit: "3",
    };
    expect((await ana.act(fields)).status).toBe(303);
    expect((await prisma.dashboardCommand.findFirstOrThrow()).payload).toEqual({ serverLogChannelId: REGISTRO, automodEnabled: true });
    expect((await ana.act({ ...fields, serverLogChannelId: "", automodEnabled: "nao" })).status).toBe(400);
    expect((await ana.act({ ...fields, antinukeLimit: "99" })).status).toBe(400);
  });

  it("ticket fechado mostra a conversa guardada; vencida não aparece", async () => {
    const user = await prisma.user.create({ data: { discordId: "200000000000000902", username: "cliente" } });
    const ticket = await prisma.ticket.create({ data: { userId: user.id, reason: "payment", status: "CLOSED", closedAt: new Date() } });
    await prisma.ticketTranscript.create({ data: { ticketId: ticket.id, content: "cliente: <b>oi</b>, paguei", messages: 1, expiresAt: new Date(Date.now() + 86_400_000) } });
    const bia = await as(BIA);
    const page = await (await bia.get(`/loja/kernyx/ticket/${ticket.id}`)).text();
    expect(page).toContain("cliente: &lt;b&gt;oi&lt;/b&gt;, paguei");
    await prisma.ticketTranscript.update({ where: { ticketId: ticket.id }, data: { expiresAt: new Date(Date.now() - 1000) } });
    expect(await (await bia.get(`/loja/kernyx/ticket/${ticket.id}`)).text()).toContain("não está guardada");
  });
});
