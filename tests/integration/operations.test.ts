// Ferramentas de operação: planilha de pedidos, sinal de vida dos bots e resumo de cada cliente.
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { prisma } from "../../src/database/client.js";
import { botBackView, botDownView, pm2Name } from "../../src/discord/bot-monitor.js";
import { addToCart } from "../../src/modules/cart/cart.service.js";
import { checkoutCart } from "../../src/modules/orders/order.service.js";
import { pixCodeForOrder } from "../../src/modules/orders/payment.service.js";
import { csvCell, ordersCsv } from "../../src/modules/stats/orders-export.js";
import { beat, isStale, readHeartbeats } from "../../src/modules/tenants/heartbeat.js";
import { tenantPayments } from "../../src/modules/tenants/tenant-overview.js";
import type { Tenant } from "../../src/modules/tenants/tenant-registry.js";
import { updateSettings } from "../../src/modules/settings/settings.service.js";
import { createCategory, createProduct, customer, hasDatabase, resetDatabase } from "./helpers.js";

describe("células da planilha", () => {
  it("protege contra fórmulas e escapa separadores", () => {
    expect(csvCell("=HIPERLINK(\"http://x\")")).toBe(`"'=HIPERLINK(""http://x"")"`);
    expect(csvCell("+5511")).toBe("'+5511");
    expect(csvCell("-10")).toBe("'-10");
    expect(csvCell("@cliente")).toBe("'@cliente");
    expect(csvCell("a;b")).toBe('"a;b"');
    expect(csvCell("linha\nquebrada")).toBe('"linha\nquebrada"');
    expect(csvCell(null)).toBe("");
    expect(csvCell("Loja do João")).toBe("Loja do João");
  });
});

describe("monitor dos bots", () => {
  it("nome do processo no PM2", () => {
    expect(pm2Name({ id: "kernyx" }, { product: "kex" })).toBe("loja-bot");
    expect(pm2Name({ id: "kernyx" }, { product: "nyx" })).toBe("nyx");
    expect(pm2Name({ id: "loja-do-joao" }, { product: "kex" })).toBe("loja-loja-do-joao");
    expect(pm2Name({ id: "loja-do-joao" }, { product: "nyx" })).toBe("nyx-loja-do-joao");
    const heartbeat = { appId: "1", product: "nyx" as const, at: new Date() };
    expect(JSON.stringify(botDownView({ id: "loja-do-joao", name: "Loja do João" }, heartbeat).components[0]!.toJSON())).toContain("pm2 logs nyx-loja-do-joao");
    expect(JSON.stringify(botBackView({ id: "x", name: "X" }, heartbeat).components[0]!.toJSON())).toContain("voltou");
  });
});

describe.skipIf(!hasDatabase)("operação (banco)", () => {
  beforeEach(async () => {
    await resetDatabase();
  });
  afterAll(async () => {
    if (hasDatabase) await resetDatabase();
    await prisma.$disconnect();
  });

  it("planilha: um pedido por linha, valores com vírgula e forma de pagamento", async () => {
    const product = await createProduct({ categoryId: (await createCategory()).id, priceCents: 1990, stockMode: "UNLIMITED" });
    const who = { ...customer(), username: "=cmd|' /C calc'!A0" };
    await addToCart(who, product.id, 2);
    const order = await checkoutCart(who);
    const { csv, count } = await ordersCsv("today");
    expect(count).toBe(1);
    expect(csv.startsWith("﻿Pedido;Criado em")).toBe(true);
    const line = csv.split("\r\n")[1]!;
    expect(line).toContain(order.code);
    expect(line).toContain("39,80");
    expect(line).toContain("PIX manual");
    expect(line).toContain("'=cmd"); // o nome do cliente não vira fórmula
  });

  it("sinal de vida: grava, lê e percebe quando para", async () => {
    const now = new Date();
    await beat("1557550625322045480", "kex", now);
    await beat("1557866195888246824", "nyx", new Date(now.getTime() - 10 * 60_000));
    const beats = await readHeartbeats();
    expect(beats).toHaveLength(2);
    expect(beats.find((b) => b.product === "kex") && isStale(beats.find((b) => b.product === "kex")!, now)).toBe(false);
    expect(isStale(beats.find((b) => b.product === "nyx")!, now)).toBe(true);
    // Não aparece como configuração da loja.
    expect(Object.keys(await import("../../src/modules/settings/settings.service.js").then((m) => m.getSettings()))).not.toContain("heartbeat:1557550625322045480");
  });

  it("PIX manual: a chave configurada pela loja vale, e cada pedido guarda o PIX do momento da compra", async () => {
    const product = await createProduct({ categoryId: (await createCategory()).id, priceCents: 1990, stockMode: "UNLIMITED" });
    const buy = async () => {
      const who = customer();
      await addToCart(who, product.id, 1);
      return checkoutCart(who);
    };

    // Sem nada configurado no Discord: usa a chave da instalação (.env).
    const legacy = await buy();
    expect(legacy.pixCopyPaste).toContain("123e4567-e89b-12d3-a456-426614174000");

    await updateSettings({ pixKey: "loja@exemplo.com", pixKeyType: "email", pixMerchantName: "LOJA NOVA", pixMerchantCity: "Itajai" }, "admin");
    const first = await buy();
    expect(first.pixCopyPaste).toContain("loja@exemplo.com");
    expect(first.pixCopyPaste).toContain("LOJA NOVA");
    expect(pixCodeForOrder(first)).toBe(first.pixCopyPaste);

    // Trocar a chave não muda o PIX de quem já tem pedido.
    await updateSettings({ pixKey: "52998224725", pixKeyType: "cpf", pixMerchantName: "OUTRA", pixMerchantCity: "Itajai" }, "admin");
    const again = await prisma.order.findUniqueOrThrow({ where: { id: first.id } });
    expect(pixCodeForOrder(again)).toBe(first.pixCopyPaste);
    expect((await buy()).pixCopyPaste).toContain("52998224725");
  });

  it("resumo do cliente: como recebe e qual conta", async () => {
    const tenant: Tenant = {
      id: "loja-teste",
      name: "Loja Teste",
      ownerDiscordId: null,
      modules: ["loja"],
      active: true,
      trialUntil: null,
      databaseUrl: process.env.DATABASE_URL!,
    };
    expect(await tenantPayments(tenant)).toEqual({ mode: "pix_manual", state: "not_connected", accountName: null });
    await prisma.paymentIntegration.create({
      data: { accountId: "555", accountName: "LOJA555", accessTokenEnc: "v1:x", connectedBy: "1", status: "CONNECTED" },
    });
    await updateSettings({ paymentMode: "mercado_pago" }, "admin");
    expect(await tenantPayments(tenant)).toEqual({ mode: "mercado_pago", state: "connected", accountName: "LOJA555" });
    expect(await tenantPayments({ ...tenant, modules: ["seguranca"] })).toBeNull();
  });
});
