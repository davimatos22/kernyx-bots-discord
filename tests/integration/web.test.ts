// Site do Kernyx (conexão do Mercado Pago e avisos) com o banco de teste e o Mercado Pago simulado.
import { createHmac } from "node:crypto";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { prisma } from "../../src/database/client.js";
import { decryptSecret, signToken } from "../../src/lib/crypto.js";
import { setClientsDir } from "../../src/modules/tenants/tenant-registry.js";
import { escapeHtml } from "../../src/web/pages.js";
import { createWebServer, redispatchPendingWebhooks, type PaymentNoticePayload } from "../../src/web/server.js";
import { FakeMercadoPago } from "../fixtures/fake-mercadopago.js";
import { hasDatabase, resetDatabase } from "./helpers.js";

describe("páginas", () => {
  it("escapa texto vindo de fora", () => {
    expect(escapeHtml(`<script>alert("x")</script>`)).toBe("&lt;script&gt;alert(&quot;x&quot;)&lt;/script&gt;");
  });
});

describe.skipIf(!hasDatabase)("site do Kernyx (banco)", () => {
  const notices: PaymentNoticePayload[] = [];
  const server = createWebServer({ notify: async (n) => void notices.push(n) });
  let base = "";
  let clientsDir = "";
  let mp: FakeMercadoPago;

  beforeAll(async () => {
    // Uma loja cliente cadastrada (o banco dela é o mesmo schema de teste).
    clientsDir = mkdtempSync(join(tmpdir(), "kernyx-clientes-"));
    mkdirSync(join(clientsDir, "loja-teste"));
    writeFileSync(join(clientsDir, "loja-teste", ".env"), `DATABASE_URL=${process.env.DATABASE_URL}\n`);
    writeFileSync(join(clientsDir, "loja-teste", "cliente.json"), JSON.stringify({ id: "loja-teste", nome: "Loja Teste", modulos: ["loja"], ativo: true }));
    mkdirSync(join(clientsDir, "loja-pausada"));
    writeFileSync(join(clientsDir, "loja-pausada", ".env"), `DATABASE_URL=${process.env.DATABASE_URL}\n`);
    writeFileSync(join(clientsDir, "loja-pausada", "cliente.json"), JSON.stringify({ id: "loja-pausada", modulos: ["loja"], ativo: false }));
    setClientsDir(clientsDir);
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });
  beforeEach(async () => {
    await resetDatabase();
    notices.length = 0;
    mp = new FakeMercadoPago().install();
  });
  afterEach(() => mp.uninstall());
  afterAll(async () => {
    server.close();
    rmSync(clientsDir, { recursive: true, force: true });
    if (hasDatabase) await resetDatabase();
    await prisma.$disconnect();
  });

  const link = (tenant: string, ttl = 900) => signToken({ tenant, user: "300000000000000001", guild: "100000000000000001" }, ttl);

  async function startConnect(tenant = "loja-teste") {
    const res = await fetch(`${base}/mp/conectar?t=${encodeURIComponent(link(tenant))}`, { redirect: "manual" });
    expect(res.status).toBe(302);
    return new URL(res.headers.get("location")!);
  }

  it("saúde", async () => {
    const res = await fetch(`${base}/saude`);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true, banco: true, parados: [] });
    expect(res.headers.get("content-security-policy")).toContain("default-src 'none'");
  });

  it("link de conexão: leva ao Mercado Pago com state e PKCE; o state fica guardado só como resumo", async () => {
    const auth = await startConnect();
    expect(auth.origin).toBe("https://auth.mercadopago.com");
    const state = auth.searchParams.get("state")!;
    expect(auth.searchParams.get("redirect_uri")).toBe("https://kernyx.test/mp/retorno");
    expect(auth.searchParams.get("code_challenge_method")).toBe("S256");
    const row = await prisma.oAuthState.findFirstOrThrow();
    expect(row.tenantId).toBe("loja-teste");
    expect(row.stateHash).not.toBe(state);
  });

  it("link vencido, adulterado ou de loja pausada/inexistente não conecta nada", async () => {
    expect((await fetch(`${base}/mp/conectar?t=${encodeURIComponent(link("loja-teste", -10))}`)).status).toBe(400);
    const [, signature] = link("loja-teste").split(".");
    const forged = Buffer.from(JSON.stringify({ tenant: "loja-pausada", user: "1", guild: "1", exp: Math.floor(Date.now() / 1000) + 600 })).toString("base64url");
    expect((await fetch(`${base}/mp/conectar?t=${forged}.${signature}`)).status).toBe(400);
    expect((await fetch(`${base}/mp/conectar?t=${encodeURIComponent(link("loja-pausada"))}`)).status).toBe(404);
    expect((await fetch(`${base}/mp/conectar?t=${encodeURIComponent(link("nao-existe"))}`)).status).toBe(404);
    expect((await fetch(`${base}/mp/conectar?t=${encodeURIComponent(link("../etc"))}`)).status).toBe(404);
    expect(await prisma.oAuthState.count()).toBe(0);
  });

  it("volta da autorização: guarda a conta criptografada na loja certa, avisa os bots e não aceita repetir", async () => {
    const auth = await startConnect();
    const account = mp.addAccount("555");
    const code = mp.authorizationCode(account);
    const back = `${base}/mp/retorno?code=${code}&state=${auth.searchParams.get("state")}`;

    const res = await fetch(back);
    expect(res.status).toBe(200);
    const html = await res.text();
    expect(html).toContain("Conta conectada");
    expect(html).not.toContain(account.token);

    const integration = await prisma.paymentIntegration.findFirstOrThrow();
    expect(integration).toMatchObject({ accountId: "555", status: "CONNECTED", connectedBy: "300000000000000001" });
    expect(decryptSecret(integration.accessTokenEnc!)).toBe(account.token);
    expect(notices).toEqual([{ topic: "integration", resourceId: integration.id, accountId: "555", action: "connected", tenant: "loja-teste" }]);
    // O código do OAuth foi trocado com o verificador PKCE guardado.
    const exchange = mp.calls.find((c) => c.path === "/oauth/token")!;
    expect((exchange.body as { code_verifier?: string }).code_verifier).toBeTruthy();

    expect((await fetch(back)).status).toBe(400); // state de uso único
    expect(await prisma.paymentIntegration.count()).toBe(1);
  });

  it("state vencido ou desconhecido, ou o dono cancelou no Mercado Pago", async () => {
    const auth = await startConnect();
    await prisma.oAuthState.updateMany({ data: { expiresAt: new Date(Date.now() - 1000) } });
    const code = mp.authorizationCode(mp.addAccount("555"));
    expect((await fetch(`${base}/mp/retorno?code=${code}&state=${auth.searchParams.get("state")}`)).status).toBe(400);
    expect((await fetch(`${base}/mp/retorno?code=${code}&state=nao-existe`)).status).toBe(400);
    expect((await fetch(`${base}/mp/retorno?error=access_denied&state=x`)).status).toBe(400);
    expect(await prisma.paymentIntegration.count()).toBe(0);
  });

  describe("avisos (webhooks)", () => {
    const secret = "assinatura-de-teste";
    const send = (body: object, options: { dataId: string; requestId: string; signature?: string }) => {
      const ts = String(Math.floor(Date.now() / 1000));
      const v1 = createHmac("sha256", secret).update(`id:${options.dataId.toLowerCase()};request-id:${options.requestId};ts:${ts};`).digest("hex");
      return fetch(`${base}/mp/webhook?data.id=${options.dataId}&type=order`, {
        method: "POST",
        headers: { "content-type": "application/json", "x-request-id": options.requestId, "x-signature": options.signature ?? `ts=${ts},v1=${v1}` },
        body: JSON.stringify(body),
      });
    };
    const body = { action: "order.processed", type: "order", user_id: 555, data: { id: "ORD01ABC" } };

    it("aviso com assinatura certa: grava, avisa os bots e responde 200", async () => {
      const res = await send(body, { dataId: "ORD01ABC", requestId: "req-1" });
      expect(res.status).toBe(200);
      expect(notices).toEqual([{ topic: "order", resourceId: "ORD01ABC", accountId: "555", action: "order.processed" }]);
      const event = await prisma.webhookEvent.findFirstOrThrow();
      expect(event).toMatchObject({ topic: "order", resourceId: "ORD01ABC", accountId: "555" });
      expect(event.dispatchedAt).not.toBeNull();
    });

    it("aviso repetido: responde 200 e não avisa de novo", async () => {
      await send(body, { dataId: "ORD01ABC", requestId: "req-1" });
      const again = await send(body, { dataId: "ORD01ABC", requestId: "req-1" });
      expect(again.status).toBe(200);
      expect(notices).toHaveLength(1);
      expect(await prisma.webhookEvent.count()).toBe(1);
    });

    it("aviso gravado mas não repassado (o site reiniciou no meio) é repassado depois", async () => {
      await prisma.webhookEvent.create({
        data: { dedupeKey: "req:perdido", topic: "order", action: "order.processed", resourceId: "ORD09XYZ", accountId: "555", payload: {}, createdAt: new Date(Date.now() - 60_000) },
      });
      const sent: PaymentNoticePayload[] = [];
      expect(await redispatchPendingWebhooks(async (n) => void sent.push(n))).toBe(1);
      expect(sent).toEqual([{ topic: "order", resourceId: "ORD09XYZ", accountId: "555", action: "order.processed" }]);
      expect(await redispatchPendingWebhooks(async (n) => void sent.push(n))).toBe(0); // uma vez só
    });

    it("aviso falso (sem assinatura ou assinatura errada) é recusado e não chega aos bots", async () => {
      expect((await send(body, { dataId: "ORD01ABC", requestId: "req-2", signature: "ts=1,v1=abc" })).status).toBe(401);
      const unsigned = await fetch(`${base}/mp/webhook?data.id=ORD01ABC&type=order`, { method: "POST", body: JSON.stringify(body) });
      expect(unsigned.status).toBe(401);
      expect(notices).toHaveLength(0);
      expect(await prisma.webhookEvent.count()).toBe(0);
    });
  });
});
