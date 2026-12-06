// Qual conta do Mercado Pago a loja usa agora e como cada pedido novo vai ser pago.
// (Separado do provider.service para o serviço de pedidos usar sem dependência circular.)
import { mercadoPagoConfig } from "../../config/env.js";
import { prisma, type Db } from "../../database/client.js";
import type { PaymentIntegration } from "../../generated/prisma/client.js";
import { BusinessRuleError } from "../../lib/errors.js";
import { audit } from "../audit/audit.service.js";
import { AuditType } from "../audit/audit.types.js";
import { getSettings } from "../settings/settings.service.js";
import { manualPixConfig, type ManualPixConfig } from "./pix-key.js";

export type { PaymentIntegration };

/** Pagamento automático: cobrança própria no Mercado Pago, confirmada pela API (nunca pelo cliente). */
export const MERCADO_PAGO = "MERCADO_PAGO";

/** Estados que a loja vê no painel de pagamentos. */
export type IntegrationState = "not_configured" | "not_connected" | "connected" | "error" | "expired" | "revoked";

export const ACTIVE_INTEGRATION_STATUSES = ["CONNECTED", "ERROR", "EXPIRED", "REVOKED"] as const;

/** A conta em uso (a mais recente que não foi desconectada), ou null. */
export function getCurrentIntegration(db: Db = prisma): Promise<PaymentIntegration | null> {
  return db.paymentIntegration.findFirst({
    where: { provider: MERCADO_PAGO, status: { in: [...ACTIVE_INTEGRATION_STATUSES] } },
    orderBy: { connectedAt: "desc" },
  });
}

export function integrationState(integration: PaymentIntegration | null): IntegrationState {
  if (!mercadoPagoConfig()) return "not_configured";
  if (!integration) return "not_connected";
  switch (integration.status) {
    case "CONNECTED":
      return "connected";
    case "ERROR":
      return "error";
    case "EXPIRED":
      return "expired";
    case "REVOKED":
      return "revoked";
    default:
      return "not_connected";
  }
}

/** Uma conta com erro passageiro (ex.: Mercado Pago fora do ar) ainda tenta cobrar. */
export function canCharge(integration: PaymentIntegration | null): integration is PaymentIntegration {
  return Boolean(integration && (integration.status === "CONNECTED" || integration.status === "ERROR") && integration.accessTokenEnc);
}

let lastProblemAlert = 0;

/** Avisa a equipe (no máximo a cada 30 minutos) sobre um problema com a conta do Mercado Pago. */
async function reportAccountProblem(summary: string): Promise<void> {
  if (Date.now() - lastProblemAlert < 30 * 60_000) return;
  lastProblemAlert = Date.now();
  await audit({ type: AuditType.PaymentAccountProblem, actorId: "system", targetType: "payment", targetId: "mercadopago", summary });
}

/** Alguém já consegue pagar nesta loja? (chave PIX cadastrada, ou Mercado Pago funcionando no modo automático) */
export async function paymentsReady(db: Db = prisma): Promise<boolean> {
  const { paymentMode } = await getSettings();
  if (paymentMode !== "mercado_pago") return (await manualPixConfig()) !== null;
  return mercadoPagoConfig() !== null && canCharge(await getCurrentIntegration(db));
}

/**
 * Forma de pagamento de um pedido novo. No modo Mercado Pago, sem conta funcionando, a loja
 * NÃO cai sozinha para o PIX manual (o dinheiro iria para outro lugar sem o dono saber): a compra
 * é recusada com um aviso e a equipe é avisada.
 */
export async function resolveCheckoutPayment(
  db: Db = prisma,
): Promise<{ paymentMethod: string; paymentIntegrationId: string | null; pix: ManualPixConfig | null }> {
  const { paymentMode } = await getSettings();
  if (paymentMode !== "mercado_pago") {
    const pix = await manualPixConfig();
    if (!pix) {
      void reportAccountProblem("A loja ainda não tem chave PIX: as compras estão pausadas. Configure em /config pagamentos → Configurar PIX manual.");
      throw new BusinessRuleError("😕 A loja ainda não configurou o PIX. Avisa a equipe do servidor!");
    }
    return { paymentMethod: "PIX", paymentIntegrationId: null, pix };
  }
  const integration = await getCurrentIntegration(db);
  if (!mercadoPagoConfig() || !canCharge(integration)) {
    void reportAccountProblem(
      "A loja está no modo Mercado Pago, mas a conta não está funcionando. As compras estão pausadas até conectar de novo (/config pagamentos).",
    );
    throw new BusinessRuleError("😕 Os pagamentos da loja estão em manutenção agora. Tenta de novo daqui a pouco ou chama o suporte.");
  }
  return { paymentMethod: MERCADO_PAGO, paymentIntegrationId: integration.id, pix: null };
}
