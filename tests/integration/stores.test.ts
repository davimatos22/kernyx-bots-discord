// Central do Kernyx: suspensão das lojas dos clientes e ficha da loja, com o banco de verdade.
// A "loja do cliente" aponta para o mesmo schema de teste (o bastante para ler e gravar como a central faz).
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { prisma } from "../../src/database/client.js";
import { AuditType } from "../../src/modules/audit/audit.types.js";
import { licenseStatus } from "../../src/modules/licenses/license.js";
import { applyTenantLicense, syncAllTenantLicenses } from "../../src/modules/licenses/license-sync.service.js";
import { clearSettingsCache, getSettings } from "../../src/modules/settings/settings.service.js";
import { buildStoreReport, storeSignals } from "../../src/modules/tenants/store-report.js";
import { findTenant, setClientsDir } from "../../src/modules/tenants/tenant-registry.js";
import { getTenantSuspension, listTenantSuspensions, reinstateTenant, suspendTenant } from "../../src/modules/tenants/tenant-suspension.js";
import { storeScreen, tenantsScreen } from "../../src/discord/screens/stores.screens.js";
import { createCategory, customer, hasDatabase, resetDatabase } from "./helpers.js";

const STAFF = "300000000000000000";
const HOUR = 3_600_000;

describe.skipIf(!hasDatabase)("lojas dos clientes: suspensão e ficha (banco)", () => {
  let dir = "";

  beforeAll(() => {
    dir = mkdtempSync(join(tmpdir(), "kernyx-lojas-"));
    mkdirSync(join(dir, "loja-cliente"), { recursive: true });
    writeFileSync(join(dir, "loja-cliente", ".env"), `DATABASE_URL=${process.env.DATABASE_URL}\n`);
    writeFileSync(
      join(dir, "loja-cliente", "cliente.json"),
      JSON.stringify({ id: "loja-cliente", nome: "Loja do Cliente", ativo: true, modulos: ["loja"], dono: "400000000000000001" }),
    );
    setClientsDir(dir);
  });
  beforeEach(async () => {
    await resetDatabase();
  });
  afterAll(async () => {
    rmSync(dir, { recursive: true, force: true });
    if (hasDatabase) await resetDatabase();
    await prisma.$disconnect();
  });

  async function licenses() {
    clearSettingsCache();
    return (await getSettings()).licenses;
  }

  it("suspender: valida o motivo, grava na loja do cliente e bloqueia pedidos novos; reativar desfaz", async () => {
    const tenant = findTenant("loja-cliente")!;
    await expect(suspendTenant(tenant, "abc", STAFF)).rejects.toThrow(/5 a 300/);
    await expect(suspendTenant({ id: "kernyx", name: "Kernyx" }, "Motivo qualquer", STAFF)).rejects.toThrow(/próprio Kernyx/);

    const suspension = await suspendTenant(tenant, "  Venda de   contas e Nitro  ", STAFF);
    expect(suspension.reason).toBe("Venda de contas e Nitro");
    await expect(suspendTenant(tenant, "De novo, outro motivo", STAFF)).rejects.toThrow(/já está suspensa/);
    expect((await listTenantSuspensions()).has("loja-cliente")).toBe(true);

    await applyTenantLicense(tenant);
    const written = await licenses();
    expect(written.suspended?.reason).toBe("Venda de contas e Nitro");
    expect(licenseStatus("kex", written, true).state).toBe("suspended");

    // A tarefa de 5 em 5 minutos mantém a suspensão.
    await syncAllTenantLicenses();
    expect((await licenses()).suspended).toBeDefined();

    await reinstateTenant(tenant, STAFF);
    await expect(reinstateTenant(tenant, STAFF)).rejects.toThrow(/não está suspensa/);
    expect(await getTenantSuspension("loja-cliente")).toBeNull();
    await syncAllTenantLicenses();
    expect((await licenses()).suspended).toBeUndefined();

    const logs = await prisma.auditLog.findMany({ where: { targetType: "tenant", targetId: "loja-cliente" }, orderBy: { createdAt: "asc" } });
    expect(logs.map((l) => l.type)).toEqual([AuditType.StoreSuspended, AuditType.StoreReinstated]);
    expect(logs.every((l) => l.actorId === STAFF)).toBe(true);
  });

  it("ficha: conta os sinais a partir do banco da loja e aponta produtos suspeitos", async () => {
    const category = await createCategory();
    await prisma.product.createMany({
      data: [
        { name: "Nitro 1 mês", priceCents: 1000, categoryId: category.id, deliveryType: "TEXT", stockMode: "UNLIMITED", active: true },
        { name: "Cargo VIP", priceCents: 990, categoryId: category.id, deliveryType: "TEXT", stockMode: "UNLIMITED", active: true },
        { name: "Cheat antigo", priceCents: 500, categoryId: category.id, deliveryType: "TEXT", stockMode: "UNLIMITED", active: false }, // fora da venda: não conta
      ],
    });
    const buyer = await prisma.user.create({ data: { discordId: customer().discordId, username: "comprador" } });
    const now = new Date();
    let seq = 0;
    const order = (data: object) => {
      seq += 1;
      return prisma.order.create({
        data: {
          code: `PED-TESTE${String(seq).padStart(3, "0")}`,
          userId: buyer.id,
          customerName: "comprador",
          subtotalCents: 1000,
          totalCents: 1000,
          expiresAt: now,
          ...data,
        },
      });
    };
    for (let n = 0; n < 3; n++) {
      await order({ status: "FAILED", paymentClaimedAt: new Date(now.getTime() - 50 * HOUR) }); // "Já paguei" não confirmado
      await order({ status: "PAID", paidAt: new Date(now.getTime() - 72 * HOUR) }); // pago sem entrega
      const refunded = await order({ status: "REFUNDED", paidAt: now, refundedAt: now });
      await prisma.review.create({ data: { orderId: refunded.id, userId: buyer.id, rating: 1, hidden: n === 0 } });
      await prisma.auditLog.create({ data: { type: AuditType.PixKeyChanged, actorId: STAFF } });
    }
    await order({ status: "DELIVERED", paidAt: now, deliveredAt: now });

    const report = await buildStoreReport(prisma, now);
    expect(report.activeProducts).toBe(2);
    expect(report.products[0]).toMatchObject({ name: "Nitro 1 mês", flagged: ["nitro"] }); // suspeitos primeiro
    expect(report.unconfirmedClaims7d).toBe(3);
    expect(report.undelivered).toBe(3);
    expect(report.refunds7d).toBe(3);
    expect(report.pixKeyChanges7d).toBe(3);
    expect(report.lowReviews30d).toBe(3); // conta a ocultada
    expect(report.rating.count).toBe(2); // a média ignora a ocultada
    expect(report.sales30d.count).toBe(4); // 3 pagos + 1 entregue
    expect(storeSignals(report).map((s) => s.key)).toEqual(["forbidden", "unconfirmed", "undelivered", "refunds", "pix", "reviews"]);

    // Telas da equipe do Kernyx montadas com esses dados.
    const json = JSON.stringify((await storeScreen("loja-cliente")).components.map((c) => c.toJSON()));
    expect(json).toContain("Nitro 1 mês");
    expect(json).toContain("Sinais para conferir");
    expect(json).toContain("store:suspend:loja-cliente");
    const list = JSON.stringify((await tenantsScreen()).components.map((c) => c.toJSON()));
    expect(list).toContain("store:select");
    await expect(storeScreen("kernyx")).rejects.toThrow(/não encontrada/);
  });
});
