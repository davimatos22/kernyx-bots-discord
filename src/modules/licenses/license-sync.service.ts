// Central do Kernyx: calcula a licença de cada cliente a partir das compras confirmadas na loja do
// Kernyx (cargos dos planos) e do teste grátis, e grava nas configurações da loja do cliente.
import { prisma } from "../../database/client.js";
import type { Prisma } from "../../generated/prisma/client.js";
import { logger } from "../../lib/logger.js";
import { getSettings } from "../settings/settings.service.js";
import { listTenants, tenantDb, type Tenant } from "../tenants/tenant-registry.js";
import { getTenantSuspension, listTenantSuspensions, type TenantSuspension } from "../tenants/tenant-suspension.js";
import { combineLicense, type LicensedProduct } from "./license.js";

export interface TenantLicense {
  tenantId: string;
  kex: Date | null | undefined;
  nyx: Date | null | undefined;
  /** Suspensa pela equipe do Kernyx (vale mais que o plano). */
  suspended?: TenantSuspension | null;
}

/** Validade de cada bot contratado pelo cliente (undefined = sem licença; null = sem prazo). */
export async function computeTenantLicense(
  tenant: Tenant,
  roleIds: Record<LicensedProduct, string[]>,
  suspensions?: Map<string, TenantSuspension>,
): Promise<TenantLicense> {
  const grants = async (ids: string[]) =>
    tenant.ownerDiscordId && ids.length > 0
      ? prisma.roleGrant.findMany({
          where: { user: { discordId: tenant.ownerDiscordId }, roleId: { in: ids } },
          select: { expiresAt: true, removedAt: true },
        })
      : [];
  return {
    tenantId: tenant.id,
    kex: tenant.modules.includes("loja") ? combineLicense(await grants(roleIds.kex), tenant.trialUntil) : undefined,
    nyx: tenant.modules.includes("seguranca") ? combineLicense(await grants(roleIds.nyx), tenant.trialUntil) : undefined,
    suspended: suspensions ? (suspensions.get(tenant.id) ?? null) : await getTenantSuspension(tenant.id),
  };
}

const iso = (value: Date | null | undefined) => (value === undefined ? undefined : value === null ? null : value.toISOString());

/** Grava a licença nas configurações da loja do cliente (o bot dele lê em até 15 segundos). */
async function writeTenantLicense(tenant: Tenant, license: TenantLicense, now = new Date()): Promise<void> {
  const suspended = license.suspended ? { reason: license.suspended.reason, at: license.suspended.at.toISOString() } : undefined;
  const value = Object.fromEntries(
    Object.entries({ kex: iso(license.kex), nyx: iso(license.nyx), suspended, updatedAt: now.toISOString() }).filter(([, v]) => v !== undefined),
  ) as Prisma.InputJsonValue;
  await tenantDb(tenant).setting.upsert({
    where: { key: "licenses" },
    create: { key: "licenses", value, updatedBy: "kernyx" },
    update: { value, updatedBy: "kernyx" },
  });
}

/** Recalcula e grava na hora a licença de um cliente (ex.: logo depois de suspender ou reativar). */
export async function applyTenantLicense(tenant: Tenant, now = new Date()): Promise<TenantLicense> {
  const { licenseRoleIds } = await getSettings();
  const license = await computeTenantLicense(tenant, licenseRoleIds);
  await writeTenantLicense(tenant, license, now);
  return license;
}

/** Tarefa da central: atualiza a licença de todos os clientes cadastrados. */
export async function syncAllTenantLicenses(now = new Date()): Promise<TenantLicense[]> {
  const { licenseRoleIds } = await getSettings();
  const suspensions = await listTenantSuspensions();
  const results: TenantLicense[] = [];
  for (const tenant of listTenants()) {
    if (tenant.id === "kernyx") continue;
    try {
      const license = await computeTenantLicense(tenant, licenseRoleIds, suspensions);
      await writeTenantLicense(tenant, license, now);
      results.push(license);
    } catch (err) {
      logger.warn({ err, tenant: tenant.id }, "Não consegui atualizar a licença do cliente.");
    }
  }
  return results;
}
