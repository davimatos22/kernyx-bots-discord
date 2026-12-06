import { createHmac } from "node:crypto";
import { afterEach, describe, expect, it } from "vitest";
import {
  amountToCents,
  authorizationUrl,
  centsToAmount,
  chargeOutcome,
  createPixCharge,
  getPixCharge,
  MercadoPagoError,
  pixExpiration,
  pkceChallenge,
  verifyWebhookSignature,
} from "../src/modules/payments/mercadopago.js";
import { FakeMercadoPago } from "./fixtures/fake-mercadopago.js";

let fake: FakeMercadoPago | null = null;
afterEach(() => {
  fake?.uninstall();
  fake = null;
});

describe("valores e prazos", () => {
  it("converte centavos para o texto da API e de volta", () => {
    expect(centsToAmount(3990)).toBe("39.90");
    expect(centsToAmount(1)).toBe("0.01");
    expect(amountToCents("39.90")).toBe(3990);
    expect(amountToCents("39.9")).toBe(3990);
    expect(amountToCents(39.9)).toBe(3990);
    expect(amountToCents("abc")).toBeNull();
    expect(amountToCents(undefined)).toBeNull();
    expect(() => centsToAmount(0)).toThrow();
  });

  it("prazo do PIX em ISO 8601, entre 30 minutos e 30 dias", () => {
    const now = new Date("2026-10-09T12:00:00Z");
    const inMinutes = (minutes: number) => new Date(now.getTime() + minutes * 60_000);
    expect(pixExpiration(inMinutes(180), now)).toBe("PT3H");
    expect(pixExpiration(inMinutes(90), now)).toBe("PT1H30M");
    expect(pixExpiration(inMinutes(5), now)).toBe("PT30M"); // mínimo do Mercado Pago
    expect(pixExpiration(inMinutes(1440), now)).toBe("P1D");
    expect(pixExpiration(inMinutes(1500), now)).toBe("P1DT1H");
    expect(pixExpiration(inMinutes(60 * 24 * 90), now)).toBe("P30D"); // máximo
  });

  it("traduz os status da API Orders", () => {
    expect(chargeOutcome("processed", "accredited")).toBe("paid");
    expect(chargeOutcome("action_required", "waiting_transfer")).toBe("pending");
    expect(chargeOutcome("expired", "expired")).toBe("closed");
    expect(chargeOutcome("canceled", "canceled")).toBe("closed");
    expect(chargeOutcome("refunded", "refunded")).toBe("refunded");
    expect(chargeOutcome("charged_back", "settled")).toBe("refunded");
    expect(chargeOutcome("processed", "algo_novo")).toBe("unknown");
    expect(chargeOutcome(undefined, undefined)).toBe("unknown");
  });
});

describe("cobrança PIX pela API Orders", () => {
  it("envia valor como texto, PIX, prazo e a chave de idempotência; repetir devolve a mesma cobrança", async () => {
    fake = new FakeMercadoPago().install();
    const account = fake.addAccount("111");
    const input = {
      externalReference: "pedido-1",
      amountCents: 3990,
      payerEmail: "pedido@kernyx.test",
      expiresAt: new Date(Date.now() + 3 * 3_600_000),
      idempotencyKey: "kernyx-order-pedido-1",
    };
    const first = await createPixCharge(account.token, input);
    const again = await createPixCharge(account.token, input);
    expect(again.orderId).toBe(first.orderId);
    expect(fake.orders.size).toBe(1);
    const call = fake.creates()[0]!;
    expect(call.idempotencyKey).toBe("kernyx-order-pedido-1");
    expect(call.body).toMatchObject({
      type: "online",
      total_amount: "39.90",
      external_reference: "pedido-1",
      transactions: { payments: [{ amount: "39.90", payment_method: { id: "pix", type: "bank_transfer" } }] },
    });
    expect(first).toMatchObject({ outcome: "pending", amountCents: 3990, externalReference: "pedido-1", currencyOk: true });
    expect(first.qrCode).toContain("br.gov.bcb.pix");
  });

  it("classifica os erros: acesso recusado, fora do ar, de outra conta", async () => {
    fake = new FakeMercadoPago().install();
    const a = fake.addAccount("111");
    const b = fake.addAccount("222");
    const charge = await createPixCharge(a.token, {
      externalReference: "p",
      amountCents: 100,
      payerEmail: "x@kernyx.test",
      expiresAt: new Date(Date.now() + 3_600_000),
      idempotencyKey: "k",
    });
    await expect(getPixCharge("token-falso", charge.orderId)).rejects.toMatchObject({ kind: "auth" });
    await expect(getPixCharge(b.token, charge.orderId)).rejects.toMatchObject({ kind: "not_found" });
    fake.failures.push("network");
    await expect(getPixCharge(a.token, charge.orderId)).rejects.toMatchObject({ kind: "temporary" });
    fake.failures.push(503);
    await expect(getPixCharge(a.token, charge.orderId)).rejects.toBeInstanceOf(MercadoPagoError);
    fake.failures.push(429);
    await expect(getPixCharge(a.token, charge.orderId)).rejects.toMatchObject({ kind: "temporary" });
  });
});

describe("OAuth", () => {
  it("monta o link de autorização com state e PKCE (S256), sem segredos", () => {
    const url = new URL(authorizationUrl({ clientId: "app-1", redirectUri: "https://kernyx.test/mp/retorno", state: "abc", codeVerifier: "v".repeat(64) }));
    expect(url.origin + url.pathname).toBe("https://auth.mercadopago.com/authorization");
    expect(url.searchParams.get("client_id")).toBe("app-1");
    expect(url.searchParams.get("response_type")).toBe("code");
    expect(url.searchParams.get("state")).toBe("abc");
    expect(url.searchParams.get("code_challenge")).toBe(pkceChallenge("v".repeat(64)));
    expect(url.searchParams.get("code_challenge_method")).toBe("S256");
    expect(url.href).not.toContain("v".repeat(64)); // o verificador nunca vai no link
  });
});

describe("assinatura dos avisos (x-signature)", () => {
  const secret = "segredo";
  const sign = (manifest: string) => createHmac("sha256", secret).update(manifest).digest("hex");

  it("aceita a assinatura certa (id em minúsculas, como na documentação)", () => {
    const v1 = sign("id:ord01abc;request-id:req-1;ts:1700000000;");
    expect(verifyWebhookSignature({ secret, signatureHeader: `ts=1700000000,v1=${v1}`, requestId: "req-1", dataId: "ORD01ABC", now: 1700000000_000 })).toBe(true);
  });

  it("recusa aviso assinado há mais de 15 minutos (aviso antigo reenviado), aceita o recente", () => {
    const v1 = sign("id:ord01abc;request-id:req-1;ts:1700000000;");
    const header = `ts=1700000000,v1=${v1}`;
    expect(verifyWebhookSignature({ secret, signatureHeader: header, requestId: "req-1", dataId: "ORD01ABC", now: 1700000000_000 + 5 * 60_000 })).toBe(true);
    expect(verifyWebhookSignature({ secret, signatureHeader: header, requestId: "req-1", dataId: "ORD01ABC", now: 1700000000_000 + 20 * 60_000 })).toBe(false);
    // ts em milissegundos também vale.
    const v1ms = sign("id:ord01abc;request-id:req-1;ts:1700000000000;");
    expect(verifyWebhookSignature({ secret, signatureHeader: `ts=1700000000000,v1=${v1ms}`, requestId: "req-1", dataId: "ORD01ABC", now: 1700000000_000 })).toBe(true);
  });

  it("recusa assinatura errada, de outro recurso, sem cabeçalho ou com outro segredo", () => {
    const v1 = sign("id:ord01abc;request-id:req-1;ts:1700000000;");
    expect(verifyWebhookSignature({ secret, signatureHeader: `ts=1700000000,v1=${v1}`, requestId: "req-1", dataId: "ORD02XYZ", now: 1700000000_000 })).toBe(false);
    expect(verifyWebhookSignature({ secret, signatureHeader: `ts=1700000001,v1=${v1}`, requestId: "req-1", dataId: "ORD01ABC", now: 1700000000_000 })).toBe(false);
    expect(verifyWebhookSignature({ secret: "outro", signatureHeader: `ts=1700000000,v1=${v1}`, requestId: "req-1", dataId: "ORD01ABC", now: 1700000000_000 })).toBe(false);
    expect(verifyWebhookSignature({ secret, signatureHeader: null, requestId: "req-1", dataId: "ORD01ABC", now: 1700000000_000 })).toBe(false);
    expect(verifyWebhookSignature({ secret, signatureHeader: "lixo", requestId: "req-1", dataId: "ORD01ABC", now: 1700000000_000 })).toBe(false);
  });
});
