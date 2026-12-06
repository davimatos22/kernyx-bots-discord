// Saúde de verdade: o sinal de vida só sai com o bot conectado ao Discord, e o /saude do site
// responde 503 quando algum bot da central parou de dar sinal (um monitor externo, como o
// UptimeRobot, avisa o dono mesmo que a própria central esteja fora do ar).
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { env } from "../../src/config/env.js";
import { prisma } from "../../src/database/client.js";
import { heartbeatTick } from "../../src/discord/jobs/index.js";
import { beat, readHeartbeats } from "../../src/modules/tenants/heartbeat.js";
import { createWebServer } from "../../src/web/server.js";
import { FakeDiscord } from "../fixtures/fake-discord.js";
import { hasDatabase, resetDatabase } from "./helpers.js";

describe.skipIf(!hasDatabase)("saúde dos bots", () => {
  const server = createWebServer({ notify: async () => undefined });
  let base = "";

  beforeAll(async () => {
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });
  beforeEach(async () => {
    await resetDatabase();
  });
  afterAll(async () => {
    server.close();
    await resetDatabase();
    await prisma.$disconnect();
  });

  it("sinal de vida só com o bot conectado ao Discord", async () => {
    const fake = new FakeDiscord({ guildId: env.DISCORD_GUILD_ID, botId: env.DISCORD_CLIENT_ID });
    const client = fake.createClient();
    // Como o discord.js faz de verdade: quando a conexão cai, só o estado da shard muda; o estado
    // geral (client.ws.status) continua "pronto" desde o primeiro login.
    const shard = client.ws.shards.first() as unknown as { status: number };
    shard.status = 5; // desconectada (ex.: token trocado, código 4004)
    await heartbeatTick(client);
    expect(await readHeartbeats()).toEqual([]);
    shard.status = 1; // reconectando
    await heartbeatTick(client);
    expect(await readHeartbeats()).toEqual([]);
    shard.status = 0; // conectada
    await heartbeatTick(client);
    expect((await readHeartbeats()).map((h) => h.appId)).toEqual([env.DISCORD_CLIENT_ID]);
  });

  it("/saude: 200 com os bots dando sinal", async () => {
    await beat("100000000000000010", "kex");
    await beat("100000000000000011", "nyx");
    const res = await fetch(`${base}/saude`);
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ ok: true });
  });

  it("/saude: 503 quando um bot parou de dar sinal há mais de 5 minutos", async () => {
    await beat("100000000000000010", "kex");
    await beat("100000000000000011", "nyx", new Date(Date.now() - 10 * 60_000));
    const res = await fetch(`${base}/saude`);
    expect(res.status).toBe(503);
    const body = (await res.json()) as { ok: boolean; parados: string[] };
    expect(body.ok).toBe(false);
    expect(body.parados).toEqual(["nyx"]);
  });

  it("/saude: registro antigo de um aplicativo que não é mais usado não deixa o site em 503 para sempre", async () => {
    await beat("100000000000000009", "kex", new Date(Date.now() - 30 * 86_400_000)); // app antigo do Kex
    await beat("100000000000000010", "kex");
    await beat("100000000000000011", "nyx");
    const res = await fetch(`${base}/saude`);
    expect(res.status).toBe(200);
  });
});
