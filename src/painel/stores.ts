// Lojas que o painel mostra: a central ("kernyx", banco deste processo) e os clientes ativos (cada um no
// próprio schema). O painel abre poucas conexões por loja (2) e fecha as que ficam paradas.
import { env } from "../config/env.js";
import { createPrismaClient, prisma } from "../database/client.js";
import type { PrismaClient } from "../generated/prisma/client.js";
import { findTenant, listTenants, type Tenant } from "../modules/tenants/tenant-registry.js";

export interface PainelStore {
  id: string;
  name: string;
  modules: string[];
  /** A loja oficial do Kernyx (central). */
  central: boolean;
  tenant: Tenant;
  db: PrismaClient;
}

const POOL_MAX = 2;
const IDLE_CLOSE_MS = 10 * 60_000;
const pools = new Map<string, { client: PrismaClient; lastUsed: number }>();

/** Banco de uma loja com o pool do painel (a central do operador lê também as lojas pausadas). */
export function tenantStoreDb(tenant: Tenant): PrismaClient {
  return storeDb(tenant);
}

function storeDb(tenant: Tenant): PrismaClient {
  if (tenant.databaseUrl === env.DATABASE_URL) return prisma;
  const entry = pools.get(tenant.databaseUrl);
  if (entry) {
    entry.lastUsed = Date.now();
    return entry.client;
  }
  const client = createPrismaClient(tenant.databaseUrl, { max: POOL_MAX });
  pools.set(tenant.databaseUrl, { client, lastUsed: Date.now() });
  return client;
}

function toStore(tenant: Tenant): PainelStore {
  return {
    id: tenant.id,
    name: tenant.id === "kernyx" ? "Kernyx (loja oficial)" : tenant.name,
    modules: tenant.modules,
    central: tenant.id === "kernyx",
    tenant,
    db: storeDb(tenant),
  };
}

/** Lojas ativas (a central primeiro). */
export function listPainelStores(): PainelStore[] {
  return listTenants()
    .filter((t) => t.active)
    .map(toStore);
}

/** Uma loja ativa pelo id da URL (ids inválidos ou de loja pausada → null). */
export function findPainelStore(id: string): PainelStore | null {
  const tenant = findTenant(id);
  return tenant?.active ? toStore(tenant) : null;
}

/** Fecha as conexões das lojas que ninguém abriu nos últimos 10 minutos. */
export async function closeIdlePools(now = Date.now()): Promise<void> {
  for (const [url, entry] of pools) {
    if (now - entry.lastUsed < IDLE_CLOSE_MS) continue;
    pools.delete(url);
    await entry.client.$disconnect().catch(() => undefined);
  }
}

export async function closeAllPools(): Promise<void> {
  const entries = [...pools.values()];
  pools.clear();
  await Promise.all(entries.map((e) => e.client.$disconnect().catch(() => undefined)));
}
