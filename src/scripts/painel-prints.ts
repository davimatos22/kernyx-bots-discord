// Fotos e conferências de todas as telas da prévia do painel (npm run painel:prints -- antes|depois).
// Precisa da prévia ligada (npm run painel:previa) e do Microsoft Edge (ou Chrome) instalado: usa o
// playwright-core com o navegador da máquina, sem baixar nada. Para cada tela, em 1366 e 390 px:
//  - salva a foto em docs/dashboard/prints/<antes|depois>/<quem>-<tela>-<largura>.jpg;
//  - confere rolagem lateral, erros no console e bloqueios de CSP, e grava o resumo em relatorio.json.
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { chromium, type Browser, type Page } from "playwright-core";

export const WIDTHS = [1366, 390] as const;
const BASE = process.env.PREVIA_URL ?? "http://localhost:8099";

export function findBrowser(): string | null {
  const candidates = [
    process.env.CHROME_PATH,
    "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe",
    "C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe",
    "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
    "/usr/bin/google-chrome",
    "/usr/bin/chromium",
    "/usr/bin/chromium-browser",
    "/usr/bin/microsoft-edge",
  ];
  return candidates.find((path): path is string => Boolean(path && existsSync(path))) ?? null;
}

export interface PageCheck {
  who: string;
  screen: string;
  width: number;
  status: number;
  horizontalScroll: boolean;
  consoleErrors: string[];
  cspViolations: string[];
}

/** Entra na prévia como admin, equipe ou operador (a página de escolha substitui o Discord). */
export async function previewLogin(browser: Browser, base: string, who: string, width: number = WIDTHS[0]): Promise<Page> {
  const context = await browser.newContext({ viewport: { width, height: width < 600 ? 844 : 900 }, deviceScaleFactor: 1 });
  const page = await context.newPage();
  await page.goto(`${base}/entrar`);
  await page.click(`a[data-quem="${who}"]`);
  await page.waitForURL(/\/lojas$/);
  return page;
}

/** Abre uma tela e confere: rolagem lateral, erros no console e bloqueios de CSP. */
export async function checkScreen(page: Page, url: string): Promise<Omit<PageCheck, "who" | "screen" | "width">> {
  const consoleErrors: string[] = [];
  const cspViolations: string[] = [];
  const onConsole = (message: { type(): string; text(): string }) => {
    const text = message.text();
    if (/Content Security Policy|Refused to (load|apply|execute)/i.test(text)) cspViolations.push(text);
    else if (message.type() === "error") consoleErrors.push(text);
  };
  // Numa página de erro (403, 404), o navegador avisa no console o próprio código da página: não conta.
  const ownStatus = (status: number) => (text: string) => !(status >= 400 && text.startsWith(`Failed to load resource: the server responded with a status of ${status}`));
  const onError = (error: Error) => consoleErrors.push(error.message);
  page.on("console", onConsole);
  page.on("pageerror", onError);
  const response = await page.goto(url, { waitUntil: "networkidle" });
  const horizontalScroll = Boolean(await page.evaluate("document.documentElement.scrollWidth > window.innerWidth"));
  page.off("console", onConsole);
  page.off("pageerror", onError);
  const status = response?.status() ?? 0;
  return { status, horizontalScroll, consoleErrors: consoleErrors.filter(ownStatus(status)), cspViolations };
}

async function main(): Promise<void> {
  const label = process.argv[2];
  if (label !== "antes" && label !== "depois") throw new Error("Use: npm run painel:prints -- antes|depois");
  const executablePath = findBrowser();
  if (!executablePath) throw new Error("Não achei o Edge nem o Chrome. Defina CHROME_PATH.");
  const map = (await (await fetch(`${BASE}/previa/mapa`)).json()) as Record<string, Record<string, string>>;
  const dir = join("docs", "dashboard", "prints", label);
  mkdirSync(dir, { recursive: true });
  const browser = await chromium.launch({ executablePath, headless: true });
  const report: PageCheck[] = [];
  try {
    for (const [who, screens] of Object.entries(map)) {
      // Uma entrada por pessoa (o painel limita as entradas por minuto); as larguras trocam na mesma aba.
      const page = await previewLogin(browser, BASE, who);
      for (const width of WIDTHS) {
        await page.setViewportSize({ width, height: width < 600 ? 844 : 900 });
        for (const [screen, path] of Object.entries(screens)) {
          // A tela de entrar é vista sem sessão.
          const target = screen === "entrar" ? await (await browser.newContext({ viewport: { width, height: 900 } })).newPage() : page;
          const check = await checkScreen(target, `${BASE}${path}`);
          await target.screenshot({ path: join(dir, `${who}-${screen}-${width}.jpg`), fullPage: true, type: "jpeg", quality: 72 });
          report.push({ who, screen, width, ...check });
          const flags = [check.horizontalScroll ? "ROLAGEM LATERAL" : "", check.consoleErrors.length ? "ERRO NO CONSOLE" : "", check.cspViolations.length ? "CSP" : ""].filter(Boolean);
          console.log(`${flags.length ? "⚠️" : "✅"} ${who} ${screen} ${width}px (${check.status})${flags.length ? ` ${flags.join(", ")}` : ""}`);
          if (target !== page) await target.context().close();
        }
      }
      await page.context().close();
    }
  } finally {
    await browser.close();
  }
  writeFileSync(join(dir, "relatorio.json"), `${JSON.stringify(report, null, 2)}\n`);
  const bad = report.filter((r) => r.horizontalScroll || r.consoleErrors.length || r.cspViolations.length);
  console.log(`\n${report.length} fotos em ${dir}; ${bad.length} com problema.`);
}

if (process.argv[1]?.replace(/\\/g, "/").endsWith("scripts/painel-prints.ts")) {
  main().catch((err: unknown) => {
    console.error(err);
    process.exit(1);
  });
}
