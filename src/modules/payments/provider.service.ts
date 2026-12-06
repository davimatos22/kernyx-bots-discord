// Pagamentos automáticos pelo Mercado Pago, do lado da loja:
//  - qual conta está conectada e se dá para vender com ela;
//  - cobrança PIX própria de cada pedido (com chave de idempotência: repetir não cobra duas vezes);
//  - conferência direto na API (webhook, conferência automática ou o botão "Verificar pagamento"):
//    só confirma se a cobrança é desta conta, deste pedido, no valor certo e em reais;
//  - cancelamento, reembolso, teste e troca/desconexão da conta.
// Cada pedido guarda a conta que gerou a cobrança: trocar de conta não muda pedidos antigos, e
// os acessos de uma conta desconectada só são apagados quando ela não tem mais pedidos esperando.
import { env, mercadoPagoConfig } from "../../config/env.js";
import { type Db, prisma, TX_OPTIONS } from "../../database/client.js";
import type { PaymentIntegration, PrismaClient } from "../../generated/prisma/client.js";
import { decryptSecret, encryptSecret } from "../../lib/crypto.js";
import { BusinessRuleError } from "../../lib/errors.js";
import { logger } from "../../lib/logger.js";
import { formatBRL } from "../../utils/money.js";
import { audit } from "../audit/audit.service.js";
import { AuditType } from "../audit/audit.types.js";
import { closeOrder, getOrderById, type OrderWithItems } from "../orders/order.service.js";
import { confirmProviderPayment, isAutomaticPayment, refundOrder, type OrderDelivery } from "../orders/payment.service.js";
import { getSettings, updateSettings } from "../settings/settings.service.js";
import { REFUND_RESTOCK_REASON, restockRefundedOrder } from "../stock/stock.service.js";
import {
  ACTIVE_INTEGRATION_STATUSES,
  canCharge,
  getCurrentIntegration,
  integrationState,
  MERCADO_PAGO,
  type IntegrationState,
} from "./integration.js";
import {
  cancelPixCharge,
  createPixCharge,
  getAccount,
  getPixCharge,
  MercadoPagoError,
  refreshAccessToken,
  refundPixCharge,
  type MpAccount,
  type OAuthTokens,
  type PixCharge,
} from "./mercadopago.js";

export type { PaymentIntegration };
export { getCurrentIntegration, integrationState, type IntegrationState } from "./integration.js";

/** Depois do vencimento, um pedido do Mercado Pago que não conseguimos conferir é encerrado mesmo assim. */
const FORCE_CLOSE_AFTER_MS = 60 * 60_000;

// ---------------------------------------------------------------------
// Conta conectada
// ---------------------------------------------------------------------

/** "joao.silva@gmail.com" → "jo***@gmail.com" (só para a loja reconhecer a conta). */
function emailHint(email: string | null): string | null {
  if (!email?.includes("@")) return null;
  const [user = "", domain] = email.split("@");
  return `${user.slice(0, 2)}***@${domain}`;
}

interface PaymentSetup {
  mode: "pix_manual" | "mercado_pago";
  integration: PaymentIntegration | null;
  state: IntegrationState;
  /** true quando os pedidos novos saem pelo Mercado Pago. */
  automatic: boolean;
}

export async function getPaymentSetup(): Promise<PaymentSetup> {
  const [{ paymentMode }, integration] = await Promise.all([getSettings(), getCurrentIntegration()]);
  const state = integrationState(integration);
  return { mode: paymentMode, integration, state, automatic: paymentMode === "mercado_pago" };
}

/**
 * Guarda uma conta recém-autorizada (chamado pelo site, no banco da loja certa). A conta anterior
 * é marcada como desconectada, mas os acessos dela continuam até os pedidos dela terminarem.
 */
export async function saveConnectedAccount(
  db: PrismaClient,
  input: { account: MpAccount; tokens: OAuthTokens; connectedBy: string },
): Promise<PaymentIntegration> {
  const now = new Date();
  return db.$transaction(async (tx) => {
    await tx.paymentIntegration.updateMany({
      where: { provider: MERCADO_PAGO, status: { in: [...ACTIVE_INTEGRATION_STATUSES] } },
      data: { status: "DISCONNECTED", disconnectedAt: now, disconnectedBy: `${input.connectedBy} (trocou de conta)` },
    });
    return tx.paymentIntegration.create({
      data: {
        provider: MERCADO_PAGO,
        status: "CONNECTED",
        accountId: input.account.id,
        accountName: input.account.nickname?.slice(0, 100) ?? null,
        accountEmailHint: emailHint(input.account.email),
        accessTokenEnc: encryptSecret(input.tokens.accessToken),
        refreshTokenEnc: input.tokens.refreshToken ? encryptSecret(input.tokens.refreshToken) : null,
        tokenExpiresAt: input.tokens.expiresAt,
        scope: input.tokens.scope?.slice(0, 300) ?? null,
        liveMode: input.tokens.liveMode ?? true,
        connectedBy: input.connectedBy,
        connectedAt: now,
        lastCheckedAt: now,
      },
    });
  }, TX_OPTIONS);
}

/** Acesso de uma conta, renovado quando falta pouco para vencer. */
async function accessTokenFor(integration: PaymentIntegration): Promise<string> {
  if (!integration.accessTokenEnc) {
    throw new MercadoPagoError("auth", "Esta conta foi desconectada e não tem mais acesso.");
  }
  const soon = Date.now() + 7 * 86_400_000;
  if (integration.tokenExpiresAt && integration.tokenExpiresAt.getTime() < soon && integration.refreshTokenEnc) {
    try {
      return (await renewTokens(integration)).accessToken;
    } catch (err) {
      if (integration.tokenExpiresAt.getTime() > Date.now()) return decryptSecret(integration.accessTokenEnc);
      throw err;
    }
  }
  if (integration.tokenExpiresAt && integration.tokenExpiresAt.getTime() <= Date.now()) {
    await markIntegration(integration.id, "EXPIRED", "A autorização do Mercado Pago venceu. Conecte a conta de novo.");
    throw new MercadoPagoError("auth", "A autorização do Mercado Pago venceu.");
  }
  return decryptSecret(integration.accessTokenEnc);
}

/**
 * Renovações em andamento. O Mercado Pago troca o refresh_token a cada renovação: duas renovações ao
 * mesmo tempo fariam a segunda usar um refresh_token já trocado. Então só uma acontece por vez.
 */
const renewing = new Map<string, Promise<OAuthTokens>>();

/** Renova o acesso (o refresh_token também muda e é guardado de novo). */
function renewTokens(integration: PaymentIntegration): Promise<OAuthTokens> {
  let task = renewing.get(integration.id);
  if (!task) {
    task = renewTokensNow(integration).finally(() => renewing.delete(integration.id));
    renewing.set(integration.id, task);
  }
  return task;
}

async function renewTokensNow(stale: PaymentIntegration): Promise<OAuthTokens> {
  const config = mercadoPagoConfig();
  // Lê de novo: outra tarefa pode ter acabado de renovar.
  const integration = (await prisma.paymentIntegration.findUnique({ where: { id: stale.id } })) ?? stale;
  if (!config || !integration.refreshTokenEnc) throw new MercadoPagoError("auth", "Não dá para renovar esta conta.");
  if (integration.accessTokenEnc && integration.tokenExpiresAt && integration.tokenExpiresAt.getTime() > Date.now() + 7 * 86_400_000) {
    return {
      accessToken: decryptSecret(integration.accessTokenEnc),
      refreshToken: decryptSecret(integration.refreshTokenEnc),
      expiresAt: integration.tokenExpiresAt,
      accountId: integration.accountId,
      scope: integration.scope,
      liveMode: integration.liveMode,
    };
  }
  try {
    const tokens = await refreshAccessToken({
      clientId: config.clientId,
      clientSecret: config.clientSecret,
      refreshToken: decryptSecret(integration.refreshTokenEnc),
    });
    await prisma.paymentIntegration.update({
      where: { id: integration.id },
      data: {
        accessTokenEnc: encryptSecret(tokens.accessToken),
        refreshTokenEnc: tokens.refreshToken ? encryptSecret(tokens.refreshToken) : integration.refreshTokenEnc,
        tokenExpiresAt: tokens.expiresAt,
        ...(integration.status === "ERROR" || integration.status === "EXPIRED" ? { status: "CONNECTED", lastError: null } : {}),
      },
    });
    return tokens;
  } catch (err) {
    if (err instanceof MercadoPagoError && err.kind !== "temporary") {
      await markIntegration(integration.id, "EXPIRED", "Não deu para renovar a autorização do Mercado Pago. Conecte a conta de novo.");
    }
    throw err;
  }
}

async function markIntegration(id: string, status: "CONNECTED" | "ERROR" | "EXPIRED" | "REVOKED", lastError: string | null): Promise<void> {
  const current = await prisma.paymentIntegration.findUnique({ where: { id }, select: { status: true, accountName: true } });
  if (!current || current.status === "DISCONNECTED") return;
  await prisma.paymentIntegration.update({ where: { id }, data: { status, lastError, lastCheckedAt: new Date() } });
  if (status !== "CONNECTED" && current.status !== status) {
    await audit({
      type: AuditType.PaymentAccountProblem,
      actorId: "system",
      targetType: "payment",
      targetId: id,
      summary: `Conta do Mercado Pago ${current.accountName ? `"${current.accountName}" ` : ""}com problema: ${lastError ?? status}`,
    });
  }
}

/** Erro de acesso numa operação: a conta precisa ser conectada de novo. */
async function handleAccessError(integration: PaymentIntegration, err: unknown): Promise<void> {
  if (err instanceof MercadoPagoError && err.kind === "auth") {
    await markIntegration(integration.id, "REVOKED", "O Mercado Pago recusou o acesso: a autorização foi tirada ou venceu. Conecte a conta de novo.");
  }
}

// ---------------------------------------------------------------------
// Cobrança de cada pedido
// ---------------------------------------------------------------------

async function recordEvent(input: {
  orderId?: string | null;
  integrationId?: string | null;
  source: string;
  providerOrderId?: string | null;
  providerStatus?: string | null;
  outcome: string;
  detail?: string | null;
}): Promise<void> {
  await prisma.paymentEvent
    .create({
      data: {
        orderId: input.orderId ?? null,
        integrationId: input.integrationId ?? null,
        source: input.source,
        providerOrderId: input.providerOrderId ?? null,
        providerStatus: input.providerStatus ?? null,
        outcome: input.outcome,
        detail: input.detail?.slice(0, 500) ?? null,
      },
    })
    .catch((err: unknown) => logger.warn({ err }, "Não consegui registrar o evento de pagamento."));
}

/** E-mail do pagador: a API exige um, e o comprador do Discord não informa. Fica no domínio do Kernyx. */
function payerEmailFor(order: Pick<OrderWithItems, "code">): string {
  const host = env.PUBLIC_URL ? new URL(env.PUBLIC_URL).hostname : "kernyx.com.br";
  return `pedido-${order.code.toLowerCase()}@${host}`;
}

/** Chave de idempotência da cobrança: a mesma para o mesmo pedido, sempre. */
function chargeIdempotencyKey(orderId: string): string {
  return `kernyx-order-${orderId}`;
}

type OrderWithIntegration = OrderWithItems & { paymentIntegration: PaymentIntegration | null };

async function loadOrder(orderId: string): Promise<OrderWithIntegration> {
  const order = await getOrderById(orderId);
  const paymentIntegration = order.paymentIntegrationId
    ? await prisma.paymentIntegration.findUnique({ where: { id: order.paymentIntegrationId } })
    : null;
  return { ...order, paymentIntegration };
}

/**
 * Gera a cobrança PIX do pedido no Mercado Pago (se ainda não existe). Pode ser chamada de novo
 * sem medo: a chave de idempotência faz o Mercado Pago devolver a mesma cobrança.
 */
export async function createChargeForOrder(orderId: string, source = "create"): Promise<{ ok: boolean; message?: string }> {
  const order = await loadOrder(orderId);
  if (!isAutomaticPayment(order) || order.status !== "PENDING") return { ok: false, message: "Pedido sem cobrança automática." };
  if (order.providerOrderId && order.pixCopyPaste) return { ok: true };
  const integration = order.paymentIntegration;
  if (!integration) return { ok: false, message: "Pedido sem conta do Mercado Pago." };

  try {
    const token = await accessTokenFor(integration);
    const charge = await createPixCharge(token, {
      externalReference: order.id,
      amountCents: order.totalCents,
      payerEmail: payerEmailFor(order),
      expiresAt: order.expiresAt,
      idempotencyKey: chargeIdempotencyKey(order.id),
    });
    if (charge.externalReference !== order.id || charge.amountCents !== order.totalCents || !charge.qrCode) {
      const detail = `Cobrança devolvida não confere (pedido ${charge.externalReference ?? "?"}, valor ${charge.amountCents ?? "?"}).`;
      await recordEvent({ orderId, integrationId: integration.id, source, providerOrderId: charge.orderId, outcome: "mismatch", detail });
      await prisma.order.update({ where: { id: orderId }, data: { providerError: detail } });
      return { ok: false, message: detail };
    }
    await prisma.order.updateMany({
      where: { id: orderId, OR: [{ providerOrderId: null }, { providerOrderId: charge.orderId }] },
      data: {
        providerOrderId: charge.orderId,
        providerPaymentId: charge.paymentId,
        providerStatus: charge.status,
        pixCopyPaste: charge.qrCode,
        providerCheckedAt: new Date(),
        providerError: null,
      },
    });
    if (integration.status === "ERROR") await markIntegration(integration.id, "CONNECTED", null);
    await recordEvent({ orderId, integrationId: integration.id, source, providerOrderId: charge.orderId, providerStatus: charge.status, outcome: "created" });
    return { ok: true };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    logger.warn({ err, orderId }, "Não consegui gerar o PIX no Mercado Pago.");
    await handleAccessError(integration, err);
    if (err instanceof MercadoPagoError && err.kind === "rejected") {
      await markIntegration(integration.id, "ERROR", `O Mercado Pago recusou a cobrança: ${message}. Confira se a conta tem uma chave PIX cadastrada.`);
    }
    await prisma.order.update({ where: { id: orderId }, data: { providerError: message.slice(0, 300) } });
    await recordEvent({ orderId, integrationId: integration.id, source, outcome: "error", detail: message });
    return { ok: false, message };
  }
}

export type SyncOutcome = "paid" | "already_paid" | "pending" | "closed" | "refunded" | "mismatch" | "error" | "skipped";

export interface SyncResult {
  outcome: SyncOutcome;
  order: OrderWithItems;
  /** Quando o pagamento foi confirmado agora: o que entregar ao cliente. */
  delivery?: OrderDelivery;
  recovered?: boolean;
  message?: string;
}

/** O que a cobrança precisa ter para o pedido ser dado como pago. */
function chargeProblem(charge: PixCharge, order: Pick<OrderWithItems, "id" | "totalCents">): string | null {
  if (charge.externalReference !== order.id) return `a cobrança é de outro pedido (${charge.externalReference ?? "sem referência"})`;
  if (charge.amountCents !== order.totalCents) {
    return `o valor não confere (cobrança ${charge.amountCents === null ? "?" : formatBRL(charge.amountCents)}, pedido ${formatBRL(order.totalCents)})`;
  }
  if (!charge.currencyOk) return "a moeda ou o país da cobrança não é o Brasil (BRL)";
  return null;
}

/**
 * Confere o pedido direto no Mercado Pago e age conforme a resposta. É o único caminho que dá um
 * pedido automático como pago, e pode ser chamado várias vezes (aviso repetido, botão, conferência):
 * a confirmação acontece uma vez só.
 */
export async function syncOrderWithProvider(orderId: string, source: string): Promise<SyncResult> {
  let order = await loadOrder(orderId);
  if (!isAutomaticPayment(order)) return { outcome: "skipped", order };

  if (!order.providerOrderId) {
    if (order.status !== "PENDING") return { outcome: "skipped", order };
    const created = await createChargeForOrder(orderId, source);
    return { outcome: created.ok ? "pending" : "error", order: await getOrderById(orderId), message: created.message };
  }
  const integration = order.paymentIntegration;
  if (!integration) return { outcome: "error", order, message: "Pedido sem conta do Mercado Pago." };

  let charge: PixCharge;
  try {
    // Sempre com a conta que gerou a cobrança: se ela não enxerga a cobrança, não é desta conta.
    charge = await getPixCharge(await accessTokenFor(integration), order.providerOrderId);
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    await handleAccessError(integration, err);
    const outcome = err instanceof MercadoPagoError && err.kind === "not_found" ? "mismatch" : "error";
    await recordEvent({ orderId, integrationId: integration.id, source, providerOrderId: order.providerOrderId, outcome, detail: message });
    if (outcome === "mismatch") await reportMismatch(order, "a cobrança não foi encontrada na conta do Mercado Pago da loja");
    return { outcome, order, message };
  }

  await prisma.order.update({
    where: { id: orderId },
    data: { providerStatus: charge.status, providerPaymentId: charge.paymentId ?? order.providerPaymentId, providerCheckedAt: new Date() },
  });
  await recordEvent({
    orderId,
    integrationId: integration.id,
    source,
    providerOrderId: charge.orderId,
    providerStatus: `${charge.status}/${charge.statusDetail}`,
    outcome: charge.outcome,
  });

  if (charge.outcome === "paid") {
    const problem = chargeProblem(charge, order);
    if (problem) {
      await recordEvent({ orderId, integrationId: integration.id, source, providerOrderId: charge.orderId, outcome: "mismatch", detail: problem });
      await reportMismatch(order, problem);
      return { outcome: "mismatch", order, message: problem };
    }
    try {
      const confirmed = await confirmProviderPayment(orderId);
      if (!confirmed) return { outcome: "already_paid", order: await getOrderById(orderId) };
      return { outcome: "paid", order: confirmed.order, delivery: confirmed.delivery, recovered: confirmed.recovered };
    } catch (err) {
      // Pago depois de expirar e o estoque acabou: a equipe precisa reembolsar ou entregar à mão.
      const message = err instanceof Error ? err.message : String(err);
      await reportMismatch(order, `o PIX caiu, mas não deu para concluir o pedido: ${message}`);
      return { outcome: "error", order: await getOrderById(orderId), message };
    }
  }

  order = await loadOrder(orderId);
  if (charge.outcome === "closed" && order.status === "PENDING") {
    const to = charge.status === "failed" ? "FAILED" : charge.status === "canceled" ? "CANCELLED" : "EXPIRED";
    await closeOrder(orderId, to, { reason: `PIX não foi pago (Mercado Pago: ${charge.status})`, actorId: "mercadopago" });
    return { outcome: "closed", order: await getOrderById(orderId) };
  }
  if (charge.outcome === "refunded" && (order.status === "PAID" || order.status === "DELIVERED")) {
    const { order: refunded } = await refundOrder(orderId, "mercadopago", {
      reason: charge.status === "charged_back" ? "Contestação (chargeback) no Mercado Pago" : "Devolvido pelo Mercado Pago",
      restock: false,
    });
    await reportMismatch(order, `o Mercado Pago marcou a cobrança como ${charge.status}: o pedido foi dado como reembolsado`);
    return { outcome: "refunded", order: refunded };
  }
  // Nada mudou agora (ex.: aviso repetido de um pedido que já estava encerrado).
  if (charge.outcome === "closed" || charge.outcome === "refunded") return { outcome: "skipped", order };
  return { outcome: "pending", order };
}

async function reportMismatch(order: Pick<OrderWithItems, "id" | "code">, problem: string): Promise<void> {
  await audit({
    type: AuditType.PaymentMismatch,
    actorId: "system",
    targetType: "order",
    targetId: order.id,
    summary: `Pedido ${order.code}: ${problem}. Nada foi entregue automaticamente; confira no app do Mercado Pago.`,
  });
}

/** Cancela a cobrança no Mercado Pago (pedido cancelado ou vencido), para ninguém pagar depois. */
export async function cancelProviderCharge(orderId: string, source = "cancel"): Promise<void> {
  const order = await loadOrder(orderId);
  if (!isAutomaticPayment(order) || !order.providerOrderId || !order.paymentIntegration) return;
  try {
    const charge = await cancelPixCharge(await accessTokenFor(order.paymentIntegration), order.providerOrderId, `kernyx-cancel-${order.id}`);
    await prisma.order.update({ where: { id: orderId }, data: { providerStatus: charge.status, providerCheckedAt: new Date() } });
    await recordEvent({ orderId, integrationId: order.paymentIntegration.id, source, providerOrderId: order.providerOrderId, providerStatus: charge.status, outcome: "canceled" });
  } catch (err) {
    await recordEvent({
      orderId,
      integrationId: order.paymentIntegration.id,
      source,
      providerOrderId: order.providerOrderId,
      outcome: "error",
      detail: err instanceof Error ? err.message : String(err),
    });
  }
}

/** Pedidos automáticos esperando pagamento, dos menos conferidos para os mais. */
export function listPendingAutomaticOrders(limit = 25): Promise<{ id: string; expiresAt: Date }[]> {
  return prisma.order.findMany({
    where: { status: "PENDING", paymentMethod: MERCADO_PAGO },
    orderBy: [{ providerCheckedAt: { sort: "asc", nulls: "first" } }],
    select: { id: true, expiresAt: true },
    take: limit,
  });
}

/**
 * Pedido automático vencido: confere uma última vez (o PIX pode ter caído no último segundo);
 * se não foi pago, cancela a cobrança e encerra o pedido (o estoque volta). Se o Mercado Pago não
 * responde por muito tempo, encerra mesmo assim para não prender o estoque, e avisa a equipe.
 */
export async function expireAutomaticOrder(orderId: string, now = new Date()): Promise<SyncResult> {
  const result = await syncOrderWithProvider(orderId, "reconcile");
  if (result.outcome !== "pending" && result.outcome !== "error") return result;
  const order = result.order;
  if (order.status !== "PENDING" || order.expiresAt > now) return result;
  if (result.outcome === "error" && now.getTime() - order.expiresAt.getTime() < FORCE_CLOSE_AFTER_MS) return result;

  await cancelProviderCharge(orderId, "reconcile");
  const changed = await closeOrder(orderId, "EXPIRED", {
    reason: result.outcome === "error" ? "Prazo esgotado (o Mercado Pago não respondeu na conferência)" : "Prazo de pagamento esgotado",
    actorId: "system",
  });
  if (changed && result.outcome === "error") {
    await reportMismatch(order, "o prazo acabou e o Mercado Pago não respondeu: o pedido foi encerrado. Se o cliente pagou, recupere o pedido");
  }
  return { outcome: changed ? "closed" : result.outcome, order: await getOrderById(orderId) };
}

/** Reembolso de um pedido automático: devolve no Mercado Pago e só então marca no Kernyx. */
export async function refundAutomaticOrder(
  orderId: string,
  staffDiscordId: string,
  options: { reason: string | null; restock: boolean },
): Promise<{ order: OrderWithItems; restocked: number; pending: boolean }> {
  const order = await loadOrder(orderId);
  if (!order.providerOrderId || !order.paymentIntegration) {
    throw new BusinessRuleError("Este pedido não tem cobrança no Mercado Pago para devolver.");
  }
  if (order.status !== "PAID" && order.status !== "DELIVERED") throw new BusinessRuleError("Só pedidos pagos podem ser reembolsados.");
  let charge: PixCharge;
  try {
    charge = await refundPixCharge(await accessTokenFor(order.paymentIntegration), order.providerOrderId, `kernyx-refund-${order.id}`);
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    await recordEvent({ orderId, integrationId: order.paymentIntegration.id, source: "refund", providerOrderId: order.providerOrderId, outcome: "error", detail: message });
    throw new BusinessRuleError(
      `O Mercado Pago não fez o reembolso: ${message}\nConfira se a conta tem saldo. Nada mudou no pedido.`,
    );
  }
  await recordEvent({ orderId, integrationId: order.paymentIntegration.id, source: "refund", providerOrderId: charge.orderId, providerStatus: charge.status, outcome: charge.outcome });
  const result = await refundOrder(orderId, staffDiscordId, options).catch(async (err: unknown) => {
    // O aviso do Mercado Pago pode marcar o reembolso entre a devolução e esta gravação: o dinheiro já voltou,
    // então não é erro. Só falta o que a equipe pediu (devolver ao estoque), uma vez só.
    const current = await loadOrder(orderId);
    if (current.status !== "REFUNDED") throw err;
    const restocked = options.restock
      ? await prisma.$transaction(async (tx) => {
          const already = await tx.stockMovement.count({ where: { orderId, reason: REFUND_RESTOCK_REASON } });
          return already > 0 ? 0 : restockRefundedOrder(tx, orderId, staffDiscordId);
        }, TX_OPTIONS)
      : 0;
    return { order: await getOrderById(orderId), restocked };
  });
  await prisma.order.update({ where: { id: orderId }, data: { providerStatus: charge.status } });
  // PIX às vezes fica "em processamento" no Banco Central antes de voltar ao pagador.
  return { ...result, pending: charge.outcome !== "refunded" };
}

// ---------------------------------------------------------------------
// Painel: testar, escolher o modo e desconectar
// ---------------------------------------------------------------------

interface ConnectionTest {
  ok: boolean;
  account: MpAccount | null;
  pixOk: boolean | null;
  message: string;
}

/**
 * Testa a conta sem cobrar ninguém: confere o acesso e gera um PIX de R$ 1,00 que é cancelado na hora
 * (prova que a conta tem chave PIX cadastrada). Ninguém paga esse PIX.
 */
export async function testConnection(actorId: string): Promise<ConnectionTest> {
  const integration = await getCurrentIntegration();
  if (!integration) return { ok: false, account: null, pixOk: null, message: "Nenhuma conta conectada." };
  try {
    const token = await accessTokenFor(integration);
    const account = await getAccount(token);
    if (account.id !== integration.accountId) {
      await markIntegration(integration.id, "ERROR", "O acesso guardado é de outra conta do Mercado Pago. Conecte de novo.");
      return { ok: false, account, pixOk: null, message: "O acesso guardado é de outra conta. Conecte de novo." };
    }
    let pixOk = false;
    let pixMessage = "";
    try {
      const test = await createPixCharge(token, {
        externalReference: `teste-${integration.id}-${Date.now()}`,
        amountCents: 100,
        payerEmail: `teste@${env.PUBLIC_URL ? new URL(env.PUBLIC_URL).hostname : "kernyx.com.br"}`,
        expiresAt: new Date(Date.now() + 30 * 60_000),
        idempotencyKey: `kernyx-test-${integration.id}-${Date.now()}`,
      });
      pixOk = Boolean(test.qrCode);
      await cancelPixCharge(token, test.orderId, `kernyx-test-cancel-${test.orderId}`).catch(() => undefined);
    } catch (err) {
      if (err instanceof MercadoPagoError && err.kind === "auth") throw err;
      pixMessage = err instanceof Error ? err.message : String(err);
    }
    await prisma.paymentIntegration.update({
      where: { id: integration.id },
      data: {
        status: pixOk ? "CONNECTED" : "ERROR",
        lastCheckedAt: new Date(),
        lastError: pixOk ? null : `Não consegui gerar um PIX: ${pixMessage}. Cadastre uma chave PIX no app do Mercado Pago.`,
        accountName: account.nickname?.slice(0, 100) ?? integration.accountName,
        accountEmailHint: emailHint(account.email) ?? integration.accountEmailHint,
      },
    });
    logger.info({ actorId, integrationId: integration.id, pixOk }, "Conexão do Mercado Pago testada.");
    return {
      ok: pixOk,
      account,
      pixOk,
      message: pixOk ? "Tudo certo: a conta responde e gera PIX." : "A conta responde, mas não gerou PIX. Cadastre uma chave PIX no app do Mercado Pago.",
    };
  } catch (err) {
    await handleAccessError(integration, err);
    const message = err instanceof Error ? err.message : String(err);
    if (!(err instanceof MercadoPagoError && err.kind === "auth")) await markIntegration(integration.id, "ERROR", message);
    return { ok: false, account: null, pixOk: null, message };
  }
}

/** Liga o modo Mercado Pago (só com uma conta funcionando) ou volta ao PIX manual. */
export async function setPaymentMode(mode: "pix_manual" | "mercado_pago", actorId: string): Promise<void> {
  if (mode === "mercado_pago") {
    if (!mercadoPagoConfig()) throw new BusinessRuleError("O Mercado Pago ainda não está disponível neste bot.");
    const integration = await getCurrentIntegration();
    if (!canCharge(integration)) throw new BusinessRuleError("Conecte uma conta do Mercado Pago que esteja funcionando antes de ligar.");
  }
  await updateSettings({ paymentMode: mode }, actorId);
  await audit({
    type: AuditType.PaymentModeChanged,
    actorId,
    targetType: "settings",
    targetId: "paymentMode",
    summary: mode === "mercado_pago" ? "A loja agora recebe pelo Mercado Pago (confirmação automática)." : "A loja voltou para o PIX manual (a equipe confere).",
  });
}

/**
 * Desconecta a conta: a loja volta ao PIX manual. Pedidos que ainda esperam pagamento nesta conta
 * continuam sendo conferidos com ela; os acessos são apagados quando eles terminarem.
 */
export async function disconnectAccount(actorId: string): Promise<{ pendingOrders: number }> {
  const integration = await getCurrentIntegration();
  if (!integration) throw new BusinessRuleError("Nenhuma conta conectada.");
  await prisma.paymentIntegration.update({
    where: { id: integration.id },
    data: { status: "DISCONNECTED", disconnectedAt: new Date(), disconnectedBy: actorId },
  });
  const { paymentMode } = await getSettings();
  if (paymentMode === "mercado_pago") await updateSettings({ paymentMode: "pix_manual" }, actorId);
  await audit({
    type: AuditType.PaymentAccountDisconnected,
    actorId,
    targetType: "payment",
    targetId: integration.id,
    summary: `Conta do Mercado Pago${integration.accountName ? ` "${integration.accountName}"` : ""} desconectada. A loja voltou para o PIX manual.`,
  });
  await wipeIdleTokens();
  return { pendingOrders: await prisma.order.count({ where: { paymentIntegrationId: integration.id, status: "PENDING" } }) };
}

/** Apaga os acessos das contas desconectadas que não têm mais pedidos esperando. */
export async function wipeIdleTokens(): Promise<number> {
  const idle = await prisma.paymentIntegration.findMany({
    where: { status: "DISCONNECTED", accessTokenEnc: { not: null }, orders: { none: { status: "PENDING" } } },
    select: { id: true },
  });
  if (idle.length === 0) return 0;
  await prisma.paymentIntegration.updateMany({
    where: { id: { in: idle.map((i) => i.id) } },
    data: { accessTokenEnc: null, refreshTokenEnc: null },
  });
  return idle.length;
}

/** Tarefa diária: renova acessos que vencem em menos de 30 dias. */
export async function renewExpiringTokens(): Promise<void> {
  const soon = new Date(Date.now() + 30 * 86_400_000);
  const due = await prisma.paymentIntegration.findMany({
    where: { status: { in: ["CONNECTED", "ERROR"] }, tokenExpiresAt: { lt: soon }, refreshTokenEnc: { not: null } },
  });
  for (const integration of due) {
    await renewTokens(integration).catch((err: unknown) => logger.warn({ err, integrationId: integration.id }, "Não consegui renovar o acesso do Mercado Pago."));
  }
}

/**
 * Aviso de "autorização tirada" vindo do site: confere com o Mercado Pago antes de marcar a conta.
 * Esse aviso não tem a conta na parte assinada, então um aviso falso ou repetido não pode pausar as
 * vendas de uma loja: só marca se o acesso foi mesmo recusado (erro de autorização). Se o Mercado Pago
 * não responder agora, nada muda (a conferência periódica percebe depois). true = alguma conta marcada.
 */
export async function revokeIfAuthorizationGone(accountId: string): Promise<boolean> {
  const integrations = await prisma.paymentIntegration.findMany({ where: { accountId, status: { in: ["CONNECTED", "ERROR", "EXPIRED"] } } });
  let revoked = false;
  for (const integration of integrations) {
    try {
      await getAccount(await accessTokenFor(integration));
    } catch (err) {
      if (!(err instanceof MercadoPagoError) || err.kind !== "auth") continue;
      await markIntegration(integration.id, "REVOKED", "A autorização foi tirada no Mercado Pago. Conecte a conta de novo.");
      revoked = true;
    }
  }
  return revoked;
}

/** Conversas com o Mercado Pago sobre um pedido (linha do tempo do pedido no painel). */
export function listPaymentEvents(orderId: string, db: Db = prisma) {
  return db.paymentEvent.findMany({
    where: { orderId },
    select: { id: true, source: true, providerStatus: true, outcome: true, createdAt: true },
    orderBy: { createdAt: "asc" },
    take: 50,
  });
}
