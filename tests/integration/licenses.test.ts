// Central de licenças: compras confirmadas na loja do Kernyx (cargos dos planos) + teste grátis
// viram a licença gravada na loja de cada cliente.
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { prisma } from "../../src/database/client.js";
import { licenseStatus } from "../../src/modules/licenses/license.js";
import { syncAllTenantLicenses } from "../../src/modules/licenses/license-sync.service.js";
import { clearSettingsCache, getSettings, updateSettings } from "../../src/modules/settings/settings.service.js";
import { setClientsDir } from "../../src/modules/tenants/tenant-registry.js";
import { hasDatabase, resetDatabase } from "./helpers.js";

const DAY = 86_400_000;
const OWNER = "400000000000000001";
const ROLE_KEX = "500000000000000001";
const ROLE_BOTH = "500000000000000003";

describe.skipIf(!hasDatabase)("licenças dos clientes (banco)", () => {
  let dir = "";
  const writeClient = (info: object) => {
    mkdirSync(join(dir, "loja-cliente"), { recursive: true });
    writeFileSync(join(dir, "loja-cliente", ".env"), `DATABASE_URL=${process.env.DATABASE_URL}\n`);
    writeFileSync(join(dir, "loja-cliente", "cliente.json"), JSON.stringify({ id: "loja-cliente", ativo: true, ...info }));
  };

  beforeAll(() => {
    dir = mkdtempSync(join(tmpdir(), "kernyx-licencas-"));
    setClientsDir(dir);
  });
  beforeEach(async () => {
    await resetDatabase();
    await updateSettings({ licenseRoleIds: { kex: [ROLE_KEX, ROLE_BOTH], nyx: [ROLE_BOTH] } }, "admin");
  });
  afterAll(async () => {
    rmSync(dir, { recursive: true, force: true });
    if (hasDatabase) await resetDatabase();
    await prisma.$disconnect();
  });

  async function grant(roleId: string, expiresAt: Date | null, removedAt: Date | null = null) {
    const user = await prisma.user.upsert({ where: { discordId: OWNER }, create: { discordId: OWNER, username: "dono" }, update: {} });
    const category = await prisma.category.create({ data: { name: `Planos ${Math.random()}` } });
    const product = await prisma.product.create({
      data: { name: "Plano", priceCents: 2990, categoryId: category.id, deliveryType: "ROLE", stockMode: "UNLIMITED", active: true },
    });
    await prisma.roleGrant.create({ data: { userId: user.id, roleId, productId: product.id, expiresAt, removedAt, renewedAt: new Date() } });
  }

  async function licenses() {
    clearSettingsCache();
    return (await getSettings()).licenses;
  }

  it("cliente só com o Kex: o plano pago vira licença do Kex; a Nyx não foi contratada", async () => {
    writeClient({ dono: OWNER, modulos: ["loja"] });
    await grant(ROLE_KEX, new Date(Date.now() + 30 * DAY));
    await syncAllTenantLicenses();
    const value = await licenses();
    expect(value.updatedAt).toBeTruthy();
    expect(new Date(value.kex!).getTime()).toBeGreaterThan(Date.now() + 29 * DAY);
    expect(value.nyx).toBeUndefined();
    expect(licenseStatus("kex", value, true).state).toBe("active");
  });

  it("cliente com os dois pelo plano Kex + Nyx", async () => {
    writeClient({ dono: OWNER, modulos: ["loja", "seguranca"] });
    await grant(ROLE_BOTH, new Date(Date.now() + 30 * DAY));
    await syncAllTenantLicenses();
    const value = await licenses();
    expect(licenseStatus("kex", value, true).state).toBe("active");
    expect(licenseStatus("nyx", value, true).state).toBe("active");
  });

  it("só o teste grátis; depois de vencer e passar a tolerância, para", async () => {
    writeClient({ dono: OWNER, modulos: ["loja"], testeAte: new Date(Date.now() + 7 * DAY).toISOString() });
    await syncAllTenantLicenses();
    expect(licenseStatus("kex", await licenses(), true).state).toBe("active");

    writeClient({ dono: OWNER, modulos: ["loja"], testeAte: new Date(Date.now() - 5 * DAY).toISOString() });
    await syncAllTenantLicenses();
    expect(licenseStatus("kex", await licenses(), true).state).toBe("expired");
  });

  it("cliente sem dono e sem teste: sem licença", async () => {
    writeClient({ modulos: ["loja"] });
    await syncAllTenantLicenses();
    expect(licenseStatus("kex", await licenses(), true)).toEqual({ state: "expired", until: null });
  });

  it("um plano vencido de outro cargo não vale para o Kex", async () => {
    writeClient({ dono: OWNER, modulos: ["loja"] });
    await grant("500000000000000999", new Date(Date.now() + 30 * DAY));
    await syncAllTenantLicenses();
    expect((await licenses()).kex).toBeUndefined();
  });
});
