// Central do Kernyx no painel: só para quem está em PAINEL_OPERADORES e só no painel da central (para os
// outros, essas páginas nem existem: 404). Tudo aqui é leitura; suspender, reativar e mexer nas ativações
// viram comandos para o bot da central (POST /loja/kernyx/acao), que confere a permissão de novo.
import { prisma } from "../../database/client.js";
import { listBackups } from "../../lib/backup.js";
import { logger } from "../../lib/logger.js";
import { activationCounts, listOpenActivations } from "../../modules/activations/activation.service.js";
import { computeTenantLicense } from "../../modules/licenses/license-sync.service.js";
import { readSettings } from "../../modules/settings/settings.service.js";
import { isStale, latestPerProduct, readHeartbeats } from "../../modules/tenants/heartbeat.js";
import { buildStoreReport, storeSignals } from "../../modules/tenants/store-report.js";
import { tenantPayments } from "../../modules/tenants/tenant-overview.js";
import { findTenant, listTenants, type Tenant } from "../../modules/tenants/tenant-registry.js";
import { getTenantSuspension, listTenantSuspensions } from "../../modules/tenants/tenant-suspension.js";
import type { PrismaClient } from "../../generated/prisma/client.js";
import { type LoggedContext, notFound } from "../context.js";
import { send } from "../respond.js";
import { tenantStoreDb } from "../stores.js";
import { activationsBody, type BotBeat, CENTRAL_NAV, centralStoreBody, centralStoresBody, healthBody } from "../views/central.js";
import { layout } from "../views/layout.js";
import { loadStore, userBox, viewerOf } from "./store-guard.js";

/** Quem opera o Kernyx (PAINEL_OPERADORES), no painel da central. Os outros recebem 404. */
export function isOperator(ctx: LoggedContext): boolean {
  return ctx.deps.central && ctx.deps.config.operators.includes(ctx.session.discordUserId);
}

function requireOperator(ctx: LoggedContext): void {
  if (!isOperator(ctx)) throw notFound();
}

async function botBeats(db: PrismaClient, now: Date): Promise<BotBeat[]> {
  return latestPerProduct(await readHeartbeats(db)).map((b) => ({ product: b.product, online: !isStale(b, now), lastAt: b.at }));
}

const clients = () => listTenants().filter((t) => t.id !== "kernyx");

function frame(ctx: LoggedContext, active: string) {
  return {
    user: userBox(ctx),
    store: { id: "kernyx", name: "Central do Kernyx", levelLabel: "Operador" },
    nav: CENTRAL_NAV,
    active,
  };
}

/** Lê uma loja de cliente sem derrubar a página se o banco dela não responder. */
async function safely<T>(tenant: Tenant, what: string, read: () => Promise<T>): Promise<T | null> {
  try {
    return await read();
  } catch (err) {
    logger.warn({ err, tenant: tenant.id }, `Não consegui ler ${what} da loja do cliente.`);
    return null;
  }
}

export async function centralHome(ctx: LoggedContext): Promise<void> {
  requireOperator(ctx);
  await loadStore(ctx, "kernyx");
  const [settings, suspensions] = await Promise.all([readSettings(prisma), listTenantSuspensions()]);
  const rows = await Promise.all(
    clients().map(async (tenant) => {
      const db = tenantStoreDb(tenant);
      const [license, payments, bots, report] = await Promise.all([
        computeTenantLicense(tenant, settings.licenseRoleIds, suspensions),
        safely(tenant, "o pagamento", () => tenantPayments(tenant, db)),
        safely(tenant, "o sinal de vida", () => botBeats(db, ctx.now)),
        tenant.modules.includes("loja") ? safely(tenant, "a ficha", () => buildStoreReport(db, ctx.now)) : Promise.resolve(null),
      ]);
      return { tenant, license, payments, bots: bots ?? [], signals: report ? storeSignals(report).length : null };
    }),
  );
  send(ctx.res, 200, layout({ title: "Central · Lojas", ...frame(ctx, "lojas"), body: centralStoresBody({ rows, suspensions, now: ctx.now }) }));
}

export async function centralStore(ctx: LoggedContext, tenantId: string): Promise<void> {
  requireOperator(ctx);
  const tenant = findTenant(tenantId);
  if (!tenant || tenant.id === "kernyx") throw notFound();
  // As ações vão para o bot da central: confere (com o Discord) que a pessoa é da equipe da central.
  const central = await loadStore(ctx, "kernyx");
  const db = tenantStoreDb(tenant);
  const settings = await readSettings(prisma);
  const [report, suspension, license, bots] = await Promise.all([
    tenant.modules.includes("loja") ? safely(tenant, "a ficha", () => buildStoreReport(db, ctx.now)) : Promise.resolve(null),
    getTenantSuspension(tenant.id),
    computeTenantLicense(tenant, settings.licenseRoleIds),
    safely(tenant, "o sinal de vida", () => botBeats(db, ctx.now)),
  ]);
  send(
    ctx.res,
    200,
    layout({
      title: `Central · ${tenant.name}`,
      ...frame(ctx, "lojas"),
      body: centralStoreBody({
        viewer: viewerOf(central),
        tenant,
        report,
        signals: report ? storeSignals(report) : [],
        suspension,
        license,
        bots: bots ?? [],
        now: ctx.now,
      }),
    }),
  );
}

export async function centralActivations(ctx: LoggedContext): Promise<void> {
  requireOperator(ctx);
  const central = await loadStore(ctx, "kernyx");
  const activations = await listOpenActivations(100);
  send(ctx.res, 200, layout({ title: "Central · Ativações", ...frame(ctx, "ativacoes"), body: activationsBody({ viewer: viewerOf(central), activations, now: ctx.now }) }));
}

export async function centralHealth(ctx: LoggedContext): Promise<void> {
  requireOperator(ctx);
  await loadStore(ctx, "kernyx");
  const stores = await Promise.all(
    listTenants()
      .filter((t) => t.active)
      .map(async (tenant) => ({ tenant, bots: (await safely(tenant, "o sinal de vida", () => botBeats(tenantStoreDb(tenant), ctx.now))) ?? [] })),
  );
  const [pendingWebhooks, activations] = await Promise.all([
    prisma.webhookEvent.count({ where: { dispatchedAt: null, createdAt: { lte: new Date(ctx.now.getTime() - 2 * 60_000) } } }),
    activationCounts(ctx.now),
  ]);
  send(
    ctx.res,
    200,
    layout({
      title: "Central · Saúde",
      ...frame(ctx, "saude"),
      body: healthBody({ stores, pendingWebhooks, backups: listBackups(), activations, now: ctx.now }),
    }),
  );
}
