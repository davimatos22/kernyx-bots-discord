// Central do Kernyx: lista de clientes (/config clientes) e ficha de cada loja.
import { NotFoundError } from "../../lib/errors.js";
import { logger } from "../../lib/logger.js";
import { computeTenantLicense } from "../../modules/licenses/license-sync.service.js";
import { getSettings } from "../../modules/settings/settings.service.js";
import { buildStoreReport, storeSignals } from "../../modules/tenants/store-report.js";
import { tenantPayments } from "../../modules/tenants/tenant-overview.js";
import { findTenant, listTenants, tenantDb } from "../../modules/tenants/tenant-registry.js";
import { getTenantSuspension, listTenantSuspensions } from "../../modules/tenants/tenant-suspension.js";
import type { View } from "../types.js";
import { withNotice, type Notice } from "../ui/common.js";
import { storeReportView } from "../ui/stores.ui.js";
import { tenantsView } from "../ui/tenants.ui.js";
import { hexToColor } from "../ui/theme.js";

/** Os clientes, o plano de cada um e quem está suspenso. */
export async function tenantsScreen(notice?: Notice): Promise<View> {
  const settings = await getSettings();
  const suspensions = await listTenantSuspensions();
  const tenants = listTenants().filter((t) => t.id !== "kernyx");
  const rows = await Promise.all(
    tenants.map(async (tenant) => ({
      tenant,
      license: await computeTenantLicense(tenant, settings.licenseRoleIds, suspensions),
      payments: await tenantPayments(tenant).catch(() => null),
    })),
  );
  const view = tenantsView({
    color: hexToColor(settings.storeColor),
    tenants: rows,
    rolesConfigured: settings.licenseRoleIds.kex.length > 0 || settings.licenseRoleIds.nyx.length > 0,
    suspensions,
  });
  return withNotice(view, notice);
}

/** Ficha de uma loja: situação, movimento, sinais e produtos (só leitura do banco do cliente). */
export async function storeScreen(tenantId: string, notice?: Notice): Promise<View> {
  const tenant = findTenant(tenantId);
  if (!tenant || tenant.id === "kernyx") throw new NotFoundError("Loja não encontrada.");
  const settings = await getSettings();
  const report = tenant.modules.includes("loja")
    ? await buildStoreReport(tenantDb(tenant)).catch((err: unknown) => {
        logger.warn({ err, tenant: tenant.id }, "Não consegui montar a ficha da loja.");
        return null;
      })
    : null;
  const [suspension, license] = await Promise.all([getTenantSuspension(tenant.id), computeTenantLicense(tenant, settings.licenseRoleIds)]);
  return withNotice(
    storeReportView({
      tenant,
      report,
      signals: report ? storeSignals(report) : [],
      suspension,
      license,
      color: hexToColor(settings.storeColor),
    }),
    notice,
  );
}
