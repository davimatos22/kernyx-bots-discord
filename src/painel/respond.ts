// Respostas do painel com os cabeçalhos de segurança de sempre (CSP só com o próprio painel e imagens
// do Discord, sem cache, sem iframe).
import type { ServerResponse } from "node:http";

export const SECURITY_HEADERS: Record<string, string> = {
  "content-security-policy":
    "default-src 'none'; script-src 'self'; style-src 'self'; font-src 'self'; img-src 'self' data: https://cdn.discordapp.com https://media.discordapp.net; " +
    "connect-src 'self'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'",
  "x-content-type-options": "nosniff",
  "x-frame-options": "DENY",
  // "same-origin": o navegador manda a origem real nos formulários do próprio painel (com "no-referrer" ele
  // manda Origin: null e a conferência de origem recusaria tudo) e não manda nada para outros sites.
  "referrer-policy": "same-origin",
  "cache-control": "no-store",
  "permissions-policy": "camera=(), microphone=(), geolocation=()",
};

export function send(res: ServerResponse, status: number, body: string | Buffer, type = "text/html; charset=utf-8", extra: Record<string, string | string[]> = {}): void {
  if (res.headersSent) return;
  res.writeHead(status, { ...SECURITY_HEADERS, "content-type": type, ...extra });
  res.end(body);
}

export function redirect(res: ServerResponse, location: string, extra: Record<string, string | string[]> = {}): void {
  send(res, 303, "", "text/plain; charset=utf-8", { location, ...extra });
}

