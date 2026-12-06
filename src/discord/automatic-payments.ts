// Pagamentos automáticos (Mercado Pago) no Discord: o que fazer depois de cada conferência,
// a conferência periódica dos pedidos esperando PIX e os avisos que chegam pelo site do Kernyx.
//
// Os avisos (webhooks) chegam no site, que os grava e avisa todos os bots pelo PostgreSQL
// (LISTEN/NOTIFY). Cada bot só olha os próprios pedidos e sempre confere na API com a conta da
// própria loja: um aviso nunca dá nada como pago sozinho. Se um aviso se perder (bot reiniciando,
// site fora do ar), a conferência periódica pega o pagamento do mesmo jeito.
import type { Client } from "discord.js";
import pg from "pg";
import { env } from "../config/env.js";
import { prisma } from "../database/client.js";
import { logger } from "../lib/logger.js";
import {
  expireAutomaticOrder,
  listPendingAutomaticOrders,
  revokeIfAuthorizationGone,
  renewExpiringTokens,
  syncOrderWithProvider,
  wipeIdleTokens,
  type SyncResult,
} from "../modules/payments/provider.service.js";
import { notifyCustomer } from "./cart-channels.js";
import { deliverToCustomer } from "./deliveries.js";
import { sendToStaffChannel } from "./notify.js";
import { orderExpiredDm, paymentDecisionView } from "./ui/payment.ui.js";
import { accountConnectedView } from "./ui/payment-settings.ui.js";

/** Canal do PostgreSQL por onde o site avisa os bots. */
const PAYMENT_NOTICE_CHANNEL = "kernyx_payments";

interface PaymentNotice {
  topic: string;
  resourceId: string;
  accountId: string | null;
  action: string | null;
  /** Só nos avisos internos do site (ex.: conta conectada nesta loja). */
  tenant?: string;
}

/** Depois de uma conferência: entrega o que foi pago agora e avisa quem precisa saber. */
async function handleSyncResult(client: Client, result: SyncResult): Promise<void> {
  if (result.outcome === "paid" && result.delivery) {
    const customerNotified = await deliverToCustomer(client, result.order, result.delivery, { recovered: result.recovered });
    await sendToStaffChannel(
      client,
      paymentDecisionView(result.order, {
        staffId: "mercadopago",
        customerNotified,
        delivery: result.delivery,
        title: result.recovered ? "♻️ PIX caiu depois do prazo: pedido recuperado" : "💰 Pagamento confirmado pelo Mercado Pago",
      }),
    );
  }
  if (result.outcome === "closed") {
    await notifyCustomer(client, result.order.user.discordId, orderExpiredDm(result.order.code), result.order.id);
  }
}

/** Confere um pedido agora (botão, aviso ou conferência) e age conforme a resposta. */
export async function checkOrder(client: Client, orderId: string, source: string): Promise<SyncResult> {
  const result = await syncOrderWithProvider(orderId, source);
  await handleSyncResult(client, result);
  return result;
}

/** A cada 30 segundos: confere os pedidos esperando PIX e encerra os vencidos (conferindo antes). */
export async function runAutomaticPaymentJobs(client: Client): Promise<void> {
  const now = new Date();
  for (const order of await listPendingAutomaticOrders(25)) {
    try {
      const result = order.expiresAt <= now ? await expireAutomaticOrder(order.id, now) : await syncOrderWithProvider(order.id, "reconcile");
      await handleSyncResult(client, result);
    } catch (err) {
      logger.warn({ err, orderId: order.id }, "Falha ao conferir um pedido no Mercado Pago.");
    }
  }
}

/** Uma vez por hora: renova acessos perto de vencer e apaga os de contas desconectadas sem pedidos. */
export async function runIntegrationMaintenance(): Promise<void> {
  await renewExpiringTokens();
  await wipeIdleTokens();
}

/** Um aviso do site: só age se o recurso for desta loja. */
async function handlePaymentNotice(client: Client, notice: PaymentNotice): Promise<void> {
  if (notice.topic === "integration") {
    // Conta conectada pelo site: a equipe fica sabendo na hora (ninguém troca a conta de recebimento escondido).
    if (notice.tenant !== env.TENANT_ID) return;
    const integration = await prisma.paymentIntegration.findUnique({ where: { id: notice.resourceId } });
    if (integration) await sendToStaffChannel(client, accountConnectedView(integration), { ping: true });
    return;
  }
  if (notice.topic === "mp-connect") {
    if (notice.action === "application.deauthorized" && notice.accountId) await revokeIfAuthorizationGone(notice.accountId);
    return;
  }
  const order =
    notice.topic === "payment"
      ? await prisma.order.findFirst({ where: { providerPaymentId: notice.resourceId }, select: { id: true } })
      : await prisma.order.findUnique({ where: { providerOrderId: notice.resourceId }, select: { id: true } });
  if (order) await checkOrder(client, order.id, "webhook");
}

/** Escuta os avisos do site (com reconexão automática). Devolve a função que para de escutar. */
export function listenForPaymentNotices(client: Client): () => Promise<void> {
  const url = new URL(env.DATABASE_URL);
  url.searchParams.delete("schema");
  let stopped = false;
  let current: pg.Client | null = null;

  const connect = async (): Promise<void> => {
    if (stopped) return;
    const listener = new pg.Client({ connectionString: url.toString() });
    current = listener;
    const retry = () => {
      if (stopped) return;
      listener.removeAllListeners();
      void listener.end().catch(() => undefined);
      setTimeout(() => void connect(), 10_000).unref();
    };
    listener.on("error", (err) => {
      logger.warn({ err }, "Conexão dos avisos de pagamento caiu; reconectando.");
      retry();
    });
    listener.on("notification", (message) => {
      if (message.channel !== PAYMENT_NOTICE_CHANNEL || !message.payload) return;
      let notice: PaymentNotice;
      try {
        notice = JSON.parse(message.payload) as PaymentNotice;
      } catch {
        return;
      }
      if (typeof notice.resourceId !== "string" || typeof notice.topic !== "string") return;
      handlePaymentNotice(client, notice).catch((err: unknown) => logger.warn({ err }, "Falha ao tratar um aviso de pagamento."));
    });
    try {
      await listener.connect();
      await listener.query(`LISTEN ${PAYMENT_NOTICE_CHANNEL}`);
    } catch (err) {
      logger.warn({ err }, "Não consegui escutar os avisos de pagamento; tentando de novo em 10 segundos.");
      retry();
    }
  };
  void connect();
  return async () => {
    stopped = true;
    await current?.end().catch(() => undefined);
  };
}
