// Central do Kernyx: como cada cliente recebe (PIX manual ou Mercado Pago, e qual conta),
// lido do banco do próprio cliente. Só a central usa (/config clientes).
import { getCurrentIntegration, integrationState, type IntegrationState } from "../payments/integration.js";
import { settingsSchema } from "../settings/settings.definitions.js";
import type { PrismaClient } from "../../generated/prisma/client.js";
import { tenantDb, type Tenant } from "./tenant-registry.js";

export interface TenantPayments {
  mode: "pix_manual" | "mercado_pago";
  state: IntegrationState;
  accountName: string | null;
}

/** null para quem não tem a loja (só a Nyx). */
export async function tenantPayments(tenant: Tenant, db: PrismaClient = tenantDb(tenant)): Promise<TenantPayments | null> {
  if (!tenant.modules.includes("loja")) return null;
  const [row, integration] = await Promise.all([db.setting.findUnique({ where: { key: "paymentMode" } }), getCurrentIntegration(db)]);
  const mode = settingsSchema.shape.paymentMode.safeParse(row?.value ?? undefined);
  return {
    mode: mode.success ? mode.data : "pix_manual",
    state: integrationState(integration),
    accountName: integration?.accountName ?? integration?.accountId ?? null,
  };
}
