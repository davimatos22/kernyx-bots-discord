// Painel, conferência visual automática: abre cada tela num navegador de verdade (Edge ou Chrome da máquina,
// pelo playwright-core), no computador (1366 px) e no celular (390 px), e confere que a página não rola para
// o lado, não tem erro no console nem bloqueio do CSP. Sem navegador instalado, o teste é pulado.
import { chromium, type Browser, type BrowserContext } from "playwright-core";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { prisma } from "../../src/database/client.js";
import type { PrismaClient } from "../../src/generated/prisma/client.js";
import { seedBusyStore } from "../../src/painel/previa/dados.js";
import { checkScreen, findBrowser, WIDTHS } from "../../src/scripts/painel-prints.js";
import { hasDatabase, resetDatabase } from "./helpers.js";
import { fakeAccess, fakeOAuth, loginAs, type Painel, startPainel } from "./painel-helpers.js";

const ANA = { id: "300000000000000101", username: "ana.admin" };
const executablePath = findBrowser();

describe.skipIf(!hasDatabase || !executablePath)("painel: conferência visual no navegador", () => {
  let painel: Painel;
  let browser: Browser;
  let context: BrowserContext;
  const screens: Record<string, string> = {};

  beforeAll(async () => {
    await resetDatabase();
    await seedBusyStore(prisma as unknown as PrismaClient, { seed: 11, orders: 60, now: new Date(), codePrefix: "PED-" });
    const [order, product, keys, ticket, closed, customer] = await Promise.all([
      prisma.order.findFirstOrThrow({ where: { status: "WAITING_PAYMENT" } }),
      prisma.product.findFirstOrThrow({ orderBy: { name: "desc" } }),
      prisma.product.findFirstOrThrow({ where: { stockMode: "ITEMS" } }),
      prisma.ticket.findFirstOrThrow({ where: { status: "OPEN" } }),
      prisma.ticket.findFirstOrThrow({ where: { status: "CLOSED" } }),
      prisma.user.findFirstOrThrow({ orderBy: { username: "desc" } }),
    ]);
    const store = "/loja/kernyx";
    Object.assign(screens, {
      "minhas-lojas": "/lojas",
      "visao-geral": store,
      pedidos: `${store}/pedidos`,
      pedido: `${store}/pedido/${order.id}`,
      produtos: `${store}/produtos`,
      produto: `${store}/produto/${product.id}`,
      estoque: `${store}/estoque/${keys.id}`,
      categorias: `${store}/categorias`,
      cupons: `${store}/cupons`,
      clientes: `${store}/clientes`,
      cliente: `${store}/cliente/${customer.discordId}`,
      avaliacoes: `${store}/avaliacoes`,
      tickets: `${store}/tickets`,
      ticket: `${store}/ticket/${ticket.id}`,
      "ticket-fechado": `${store}/ticket/${closed.id}`,
      registro: `${store}/registro`,
      sorteios: `${store}/sorteios`,
      configuracoes: `${store}/configuracoes`,
      "nao-encontrada": `${store}/pedido/nao-existe`,
    });
    painel = await startPainel({ oauth: fakeOAuth(ANA), access: fakeAccess({ [`${ANA.id}:kernyx`]: "admin" }) });
    const [name, value] = (await loginAs(painel)).split("=") as [string, string];
    browser = await chromium.launch({ executablePath: executablePath!, headless: true });
    context = await browser.newContext({ deviceScaleFactor: 1 });
    await context.addCookies([{ name, value, url: painel.base }]);
  }, 120_000);

  afterAll(async () => {
    await browser?.close();
    await painel?.close();
    await resetDatabase();
  });

  for (const width of WIDTHS) {
    it(`todas as telas em ${width} px: sem rolagem lateral, sem erro no console e sem bloqueio do CSP`, async () => {
      const page = await context.newPage();
      await page.setViewportSize({ width, height: width < 600 ? 844 : 900 });
      const problems: string[] = [];
      for (const [screen, path] of Object.entries(screens)) {
        const check = await checkScreen(page, `${painel.base}${path}`);
        const expected = screen === "nao-encontrada" ? 404 : 200;
        if (check.status !== expected) problems.push(`${screen}: status ${check.status}`);
        if (check.horizontalScroll) problems.push(`${screen}: rola para o lado`);
        for (const error of check.consoleErrors) problems.push(`${screen}: console: ${error}`);
        for (const csp of check.cspViolations) problems.push(`${screen}: CSP: ${csp}`);
      }
      await page.close();
      expect(problems).toEqual([]);
    }, 120_000);
  }

  it("no celular o menu abre sem JavaScript (é um <details>) e marca a página atual", async () => {
    const noJs = await browser.newContext({ javaScriptEnabled: false, viewport: { width: 390, height: 844 } });
    await noJs.addCookies((await context.cookies()).map((c) => ({ ...c })));
    const page = await noJs.newPage();
    await page.goto(`${painel.base}/loja/kernyx/pedidos`);
    const link = page.locator(".menu-panel a[aria-current=page]");
    expect(await link.isVisible()).toBe(false);
    await page.click(".menu summary");
    expect(await link.isVisible()).toBe(true);
    expect((await link.textContent())?.trim()).toContain("Pedidos");
    await noJs.close();
  }, 60_000);
});
