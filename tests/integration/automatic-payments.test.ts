// Pagamento automático (Mercado Pago simulado) com o banco de verdade (schema de teste).
import { afterAll, afterEach, beforeEach, describe, expect, it } from "vitest";
import { prisma } from "../../src/database/client.js";
import { decryptSecret } from "../../src/lib/crypto.js";
import { addToCart } from "../../src/modules/cart/cart.service.js";
import { checkoutCart } from "../../src/modules/orders/order.service.js";
import { claimPayment, refundOrder } from "../../src/modules/orders/payment.service.js";
import {
  createChargeForOrder,
  disconnectAccount,
  expireAutomaticOrder,
  refundAutomaticOrder,
  revokeIfAuthorizationGone,
  saveConnectedAccount,
  setPaymentMode,
  syncOrderWithProvider,
  testConnection,
  wipeIdleTokens,
} from "../../src/modules/payments/provider.service.js";
import { updateSettings } from "../../src/modules/settings/settings.service.js";
import { setMercadoPagoFetch } from "../../src/modules/payments/mercadopago.js";
import { FakeMercadoPago, type FakeAccount } from "../fixtures/fake-mercadopago.js";
import { createCategory, createProduct, customer, hasDatabase, resetDatabase, stockOf } from "./helpers.js";

describe.skipIf(!hasDatabase)("pagamento automático pelo Mercado Pago (banco)", () => {
  let mp: FakeMercadoPago;
  let account: FakeAccount;
  let categoryId: string;

  async function connect(acc: FakeAccount, by = "300000000000000001") {
    return saveConnectedAccount(prisma, {
      account: { id: acc.id, nickname: acc.nickname, email: acc.email, siteId: "MLB" },
      tokens: {
        accessToken: acc.token,
        refreshToken: `TG-refresh-${acc.id}`,
        expiresAt: new Date(Date.now() + 180 * 86_400_000),
        accountId: acc.id,
        scope: "offline_access read write",
        liveMode: true,
      },
      connectedBy: by,
    });
  }

  async function newOrder(options: { priceCents?: number; stock?: number } = {}) {
    const product = await createProduct({
      categoryId,
      priceCents: options.priceCents ?? 2990,
      deliveryType: "TEXT",
      deliveryContent: "Seu acesso: ABC-123",
      stockMode: "COUNTER",
      stockCount: options.stock ?? 5,
    });
    const who = customer();
    await addToCart(who, product.id, 1);
    const order = await checkoutCart(who);
    return { order, product, who };
  }

  beforeEach(async () => {
    await resetDatabase();
    mp = new FakeMercadoPago().install();
    account = mp.addAccount("111");
    await connect(account);
    await setPaymentMode("mercado_pago", "300000000000000001");
    categoryId = (await createCategory()).id;
  });
  afterEach(() => mp.uninstall());
  afterAll(async () => {
    if (hasDatabase) await resetDatabase();
    await prisma.$disconnect();
  });

  it("o acesso fica guardado criptografado, nunca em texto", async () => {
    const integration = await prisma.paymentIntegration.findFirstOrThrow();
    expect(integration.accessTokenEnc).not.toContain(account.token);
    expect(decryptSecret(integration.accessTokenEnc!)).toBe(account.token);
    expect(integration.accountEmailHint).toBe("do***@exemplo.com");
  });

  it("pedido novo: cobrança própria na conta da loja, com o valor certo; repetir não cria outra", async () => {
    const { order } = await newOrder({ priceCents: 3990 });
    expect(order.paymentMethod).toBe("MERCADO_PAGO");
    expect(await createChargeForOrder(order.id)).toEqual({ ok: true });
    expect(await createChargeForOrder(order.id)).toEqual({ ok: true });
    const saved = await prisma.order.findUniqueOrThrow({ where: { id: order.id } });
    expect(saved.providerOrderId).toBeTruthy();
    expect(saved.pixCopyPaste).toContain("br.gov.bcb.pix");
    expect(mp.creates()).toHaveLength(1);
    expect(mp.creates()[0]).toMatchObject({ token: account.token, idempotencyKey: `kernyx-order-${order.id}` });
    expect(mp.orders.get(saved.providerOrderId!)).toMatchObject({ total_amount: "39.90", external_reference: order.id, owner: "111" });
  });

  it("\"Já paguei\" não vale para pedido automático", async () => {
    const { order, who } = await newOrder();
    await expect(claimPayment(order.id, who.discordId)).rejects.toThrow(/confirmado sozinho/);
  });

  it("pago no Mercado Pago: confirma, entrega e baixa o estoque uma vez só (mesmo com conferências ao mesmo tempo)", async () => {
    const { order, product } = await newOrder();
    await createChargeForOrder(order.id);
    expect((await syncOrderWithProvider(order.id, "reconcile")).outcome).toBe("pending");

    const { providerOrderId } = await prisma.order.findUniqueOrThrow({ where: { id: order.id } });
    mp.pay(providerOrderId!);
    const results = await Promise.all([1, 2, 3].map(() => syncOrderWithProvider(order.id, "webhook")));
    expect(results.filter((r) => r.outcome === "paid")).toHaveLength(1);
    expect(results.filter((r) => r.outcome === "already_paid")).toHaveLength(2);
    const paid = results.find((r) => r.outcome === "paid")!;
    expect(paid.order.status).toBe("DELIVERED");
    expect(paid.delivery?.lines[0]?.contents).toEqual(["Seu acesso: ABC-123"]);
    expect(await stockOf(product.id)).toBe(4);
    expect(await prisma.stockReservation.count({ where: { status: "CONSUMED" } })).toBe(1);
  });

  it("valor diferente no Mercado Pago: não entrega e avisa a equipe", async () => {
    const { order } = await newOrder({ priceCents: 2990 });
    await createChargeForOrder(order.id);
    const { providerOrderId } = await prisma.order.findUniqueOrThrow({ where: { id: order.id } });
    mp.pay(providerOrderId!);
    mp.totalOverride = "0.01";
    const result = await syncOrderWithProvider(order.id, "webhook");
    expect(result.outcome).toBe("mismatch");
    expect((await prisma.order.findUniqueOrThrow({ where: { id: order.id } })).status).toBe("PENDING");
    expect(await prisma.auditLog.count({ where: { type: "payment.mismatch" } })).toBe(1);
  });

  it("cobrança de outra conta (outro cliente): não é encontrada com o acesso da loja e nada é entregue", async () => {
    const { order } = await newOrder();
    const other = mp.addAccount("999");
    // Simula um id de cobrança de outra conta gravado no pedido (ex.: troca maliciosa de id).
    const foreign = await (await import("../../src/modules/payments/mercadopago.js")).createPixCharge(other.token, {
      externalReference: order.id,
      amountCents: order.totalCents,
      payerEmail: "x@kernyx.test",
      expiresAt: order.expiresAt,
      idempotencyKey: "outra-conta",
    });
    mp.pay(foreign.orderId);
    await prisma.order.update({ where: { id: order.id }, data: { providerOrderId: foreign.orderId } });
    const result = await syncOrderWithProvider(order.id, "webhook");
    expect(result.outcome).toBe("mismatch");
    expect((await prisma.order.findUniqueOrThrow({ where: { id: order.id } })).status).toBe("PENDING");
  });

  it("Mercado Pago fora do ar ao gerar o PIX: o pedido espera e a próxima conferência gera", async () => {
    const { order } = await newOrder();
    mp.failures.push(503);
    expect((await createChargeForOrder(order.id)).ok).toBe(false);
    const failed = await prisma.order.findUniqueOrThrow({ where: { id: order.id } });
    expect(failed.pixCopyPaste).toBeNull();
    expect(failed.providerError).toMatch(/indisponível/);
    expect((await syncOrderWithProvider(order.id, "reconcile")).outcome).toBe("pending");
    expect((await prisma.order.findUniqueOrThrow({ where: { id: order.id } })).pixCopyPaste).toBeTruthy();
  });

  it("acesso revogado: a conta é marcada e as compras novas param (sem cair escondido no PIX manual)", async () => {
    const { order } = await newOrder();
    await createChargeForOrder(order.id);
    mp.accounts.delete(account.token); // o dono tirou a autorização
    expect((await syncOrderWithProvider(order.id, "reconcile")).outcome).toBe("error");
    expect((await prisma.paymentIntegration.findFirstOrThrow()).status).toBe("REVOKED");
    await expect(newOrder()).rejects.toThrow(/em manutenção/);
  });

  it("aviso de \"autorização tirada\": só marca a conta como revogada se o acesso realmente parou de funcionar", async () => {
    // Aviso falso ou repetido com o acesso ainda valendo: nada muda (as vendas não param à toa).
    expect(await revokeIfAuthorizationGone(account.id)).toBe(false);
    expect((await prisma.paymentIntegration.findFirstOrThrow()).status).toBe("CONNECTED");
    // O dono tirou mesmo a autorização: aí sim.
    mp.accounts.delete(account.token);
    expect(await revokeIfAuthorizationGone(account.id)).toBe(true);
    expect((await prisma.paymentIntegration.findFirstOrThrow()).status).toBe("REVOKED");
  });

  it("venceu sem pagar: confere, cancela a cobrança no Mercado Pago e devolve o estoque", async () => {
    const { order, product } = await newOrder();
    await createChargeForOrder(order.id);
    await prisma.order.update({ where: { id: order.id }, data: { expiresAt: new Date(Date.now() - 1000) } });
    const result = await expireAutomaticOrder(order.id);
    expect(result.outcome).toBe("closed");
    expect(result.order.status).toBe("EXPIRED");
    expect(await stockOf(product.id)).toBe(5);
    const { providerOrderId } = await prisma.order.findUniqueOrThrow({ where: { id: order.id } });
    expect(mp.orders.get(providerOrderId!)?.status).toBe("canceled");
  });

  it("pagou no último segundo: na hora de vencer, confere antes e entrega", async () => {
    const { order } = await newOrder();
    await createChargeForOrder(order.id);
    const { providerOrderId } = await prisma.order.findUniqueOrThrow({ where: { id: order.id } });
    mp.pay(providerOrderId!);
    await prisma.order.update({ where: { id: order.id }, data: { expiresAt: new Date(Date.now() - 1000) } });
    expect((await expireAutomaticOrder(order.id)).outcome).toBe("paid");
  });

  it("PIX caiu depois de o pedido expirar: recupera o pedido e reserva o estoque de novo", async () => {
    const { order, product } = await newOrder();
    await createChargeForOrder(order.id);
    const { closeOrder } = await import("../../src/modules/orders/order.service.js");
    await closeOrder(order.id, "EXPIRED", { reason: "teste", actorId: "system" });
    expect(await stockOf(product.id)).toBe(5);
    const { providerOrderId } = await prisma.order.findUniqueOrThrow({ where: { id: order.id } });
    mp.pay(providerOrderId!);
    const result = await syncOrderWithProvider(order.id, "webhook");
    expect(result).toMatchObject({ outcome: "paid", recovered: true });
    expect(result.order.status).toBe("DELIVERED");
    expect(await stockOf(product.id)).toBe(4);
  });

  it("Mercado Pago fora do ar por muito tempo depois do prazo: encerra para não prender o estoque", async () => {
    const { order, product } = await newOrder();
    await createChargeForOrder(order.id);
    await prisma.order.update({ where: { id: order.id }, data: { expiresAt: new Date(Date.now() - 2 * 3_600_000) } });
    mp.failures.push(503, 503);
    const result = await expireAutomaticOrder(order.id);
    expect(result.order.status).toBe("EXPIRED");
    expect(await stockOf(product.id)).toBe(5);
    expect(await prisma.auditLog.count({ where: { type: "payment.mismatch" } })).toBe(1);
  });

  it("trocar de conta não mexe nos pedidos antigos: cada um é conferido com a conta que gerou o PIX", async () => {
    const { order: old } = await newOrder();
    await createChargeForOrder(old.id);
    const second = mp.addAccount("222");
    await connect(second);
    const { order: fresh } = await newOrder();
    await createChargeForOrder(fresh.id);

    const [a, b] = await Promise.all([
      prisma.order.findUniqueOrThrow({ where: { id: old.id } }),
      prisma.order.findUniqueOrThrow({ where: { id: fresh.id } }),
    ]);
    expect(a.paymentIntegrationId).not.toBe(b.paymentIntegrationId);
    expect(mp.orders.get(a.providerOrderId!)?.owner).toBe("111");
    expect(mp.orders.get(b.providerOrderId!)?.owner).toBe("222");

    // A conta antiga foi desconectada, mas ainda confere o pedido dela; os acessos só somem depois.
    expect(await wipeIdleTokens()).toBe(0);
    mp.pay(a.providerOrderId!);
    mp.calls.length = 0;
    expect((await syncOrderWithProvider(old.id, "webhook")).outcome).toBe("paid");
    expect(mp.calls.every((c) => c.token === account.token)).toBe(true);
    expect(await wipeIdleTokens()).toBe(1);
    expect((await prisma.paymentIntegration.findFirstOrThrow({ where: { accountId: "111" } })).accessTokenEnc).toBeNull();
  });

  it("acesso perto de vencer: renova uma vez só, mesmo com conferências ao mesmo tempo", async () => {
    const { order } = await newOrder();
    await createChargeForOrder(order.id);
    await prisma.paymentIntegration.updateMany({ data: { tokenExpiresAt: new Date(Date.now() + 2 * 86_400_000) } });
    const results = await Promise.all([1, 2, 3].map(() => syncOrderWithProvider(order.id, "reconcile")));
    expect(results.every((r) => r.outcome === "pending")).toBe(true);
    expect(mp.calls.filter((c) => c.path === "/oauth/token")).toHaveLength(1);
    const integration = await prisma.paymentIntegration.findFirstOrThrow({ where: { status: { not: "DISCONNECTED" } } });
    expect(integration.status).toBe("CONNECTED");
    expect(integration.tokenExpiresAt!.getTime()).toBeGreaterThan(Date.now() + 100 * 86_400_000);
    expect(decryptSecret(integration.refreshTokenEnc!)).toBe(mp.refreshTokens.get("111"));
  });

  it("testar a conexão não cobra ninguém: gera um PIX de R$ 1,00 e cancela", async () => {
    const result = await testConnection("300000000000000001");
    expect(result).toMatchObject({ ok: true, pixOk: true });
    const [test] = [...mp.orders.values()];
    expect(test).toMatchObject({ total_amount: "1.00", status: "canceled" });
  });

  it("desconectar volta ao PIX manual", async () => {
    const result = await disconnectAccount("300000000000000001");
    expect(result.pendingOrders).toBe(0);
    const { order } = await newOrder();
    expect(order.paymentMethod).toBe("PIX");
  });

  it("reembolso: devolve no Mercado Pago antes; se o Mercado Pago recusar, nada muda", async () => {
    const { order } = await newOrder();
    await createChargeForOrder(order.id);
    const { providerOrderId } = await prisma.order.findUniqueOrThrow({ where: { id: order.id } });
    mp.pay(providerOrderId!);
    await syncOrderWithProvider(order.id, "webhook");

    mp.refundFails = true;
    await expect(refundAutomaticOrder(order.id, "300000000000000001", { reason: null, restock: false })).rejects.toThrow(/não fez o reembolso/);
    expect((await prisma.order.findUniqueOrThrow({ where: { id: order.id } })).status).toBe("DELIVERED");

    mp.refundFails = false;
    const refunded = await refundAutomaticOrder(order.id, "300000000000000001", { reason: "teste", restock: false });
    expect(refunded.order.status).toBe("REFUNDED");
    expect(mp.orders.get(providerOrderId!)?.status).toBe("refunded");
  });

  it("reembolso: se o aviso do Mercado Pago marcar o reembolso no meio do caminho, a equipe não vê erro e o estoque volta", async () => {
    const { order, product } = await newOrder({ stock: 5 });
    await createChargeForOrder(order.id);
    const { providerOrderId } = await prisma.order.findUniqueOrThrow({ where: { id: order.id } });
    mp.pay(providerOrderId!);
    await syncOrderWithProvider(order.id, "webhook");
    const before = await stockOf(product.id);
    // O aviso de reembolso chega entre a devolução no Mercado Pago e a gravação no pedido.
    setMercadoPagoFetch(async (input, init) => {
      const response = await mp.fetch(input, init);
      if (String(input).includes("/refund")) await refundOrder(order.id, "mercadopago", { reason: null, restock: false });
      return response;
    });
    const result = await refundAutomaticOrder(order.id, "300000000000000001", { reason: "teste", restock: true });
    expect(result.order.status).toBe("REFUNDED");
    expect(await stockOf(product.id)).toBe(before + 1);
    // Clicar de novo não devolve ao estoque duas vezes.
    mp.install();
    await expect(refundAutomaticOrder(order.id, "300000000000000001", { reason: null, restock: true })).rejects.toThrow(/Só pedidos pagos/);
    expect(await stockOf(product.id)).toBe(before + 1);
  });

  it("o PIX manual continua igual quando o modo é PIX manual", async () => {
    await updateSettings({ paymentMode: "pix_manual" }, "300000000000000001");
    const { order } = await newOrder();
    expect(order.paymentMethod).toBe("PIX");
    expect((await syncOrderWithProvider(order.id, "reconcile")).outcome).toBe("skipped");
    expect(mp.creates()).toHaveLength(0);
  });
});
