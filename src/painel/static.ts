// Arquivos do próprio painel (lista fechada: nada de caminhos vindos da URL). O CSS e o JS saem com a
// versão no endereço (?v=...): o navegador guarda por 1 hora, e uma atualização muda o endereço.
// A pasta assets/ é achada a partir deste arquivo (src/painel ou dist/painel), não do diretório de onde o
// processo foi aberto: o painel acha os arquivos mesmo se o PM2 (ou alguém) ligar de outra pasta.
import { createHash } from "node:crypto";
import { readFileSync, statSync } from "node:fs";
import type { ServerResponse } from "node:http";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { SECURITY_HEADERS } from "./respond.js";

const ROOT = fileURLToPath(new URL("../../", import.meta.url));
/** Fora de produção, um arquivo editado é relido (sem reiniciar o painel). */
const WATCH = process.env.NODE_ENV !== "production";
const STATIC_FILES: Record<string, { path: string; type: string }> = {
  "/static/app.css": { path: join(ROOT, "assets", "painel", "app.css"), type: "text/css; charset=utf-8" },
  "/static/app.js": { path: join(ROOT, "assets", "painel", "app.js"), type: "text/javascript; charset=utf-8" },
  "/static/icone.svg": { path: join(ROOT, "assets", "painel", "icone.svg"), type: "image/svg+xml" },
  "/static/fonts/sora-600.ttf": { path: join(ROOT, "assets", "fonts", "Sora_600SemiBold.ttf"), type: "font/ttf" },
  "/static/fonts/sora-700.ttf": { path: join(ROOT, "assets", "fonts", "Sora_700Bold.ttf"), type: "font/ttf" },
  "/static/fonts/inter-500.ttf": { path: join(ROOT, "assets", "fonts", "Inter_500Medium.ttf"), type: "font/ttf" },
  "/static/fonts/inter-600.ttf": { path: join(ROOT, "assets", "fonts", "Inter_600SemiBold.ttf"), type: "font/ttf" },
  "/static/kex.png": { path: join(ROOT, "assets", "characters", "kex-joinha.png"), type: "image/png" },
  "/static/kex-pensando.png": { path: join(ROOT, "assets", "characters", "kex-pensando.png"), type: "image/png" },
  "/static/kex-dormindo.png": { path: join(ROOT, "assets", "characters", "kex-dormindo.png"), type: "image/png" },
  "/static/nyx.png": { path: join(ROOT, "assets", "characters", "nyx-neutra.png"), type: "image/png" },
};
const cache = new Map<string, { body: Buffer; version: string; mtime: number }>();

function load(pathname: string): { body: Buffer; version: string } | null {
  const file = STATIC_FILES[pathname];
  if (!file) return null;
  let entry = cache.get(pathname);
  const mtime = WATCH ? statSync(file.path).mtimeMs : 0;
  if (!entry || entry.mtime !== mtime) {
    const body = readFileSync(file.path);
    entry = { body, version: createHash("sha256").update(body).digest("hex").slice(0, 10), mtime };
    cache.set(pathname, entry);
  }
  return entry;
}

/** Endereço de um arquivo do painel com a versão (ex.: /static/app.css?v=1a2b3c4d5e). */
export function assetHref(pathname: "/static/app.css" | "/static/app.js"): string {
  const entry = load(pathname);
  return entry ? `${pathname}?v=${entry.version}` : pathname;
}

export function serveStatic(res: ServerResponse, pathname: string): boolean {
  const file = STATIC_FILES[pathname];
  const entry = load(pathname);
  if (!file || !entry) return false;
  // Arquivos estáticos podem ficar no cache do navegador (não têm dados de ninguém).
  res.writeHead(200, { ...SECURITY_HEADERS, "content-type": file.type, "cache-control": "public, max-age=3600" });
  res.end(entry.body);
  return true;
}
