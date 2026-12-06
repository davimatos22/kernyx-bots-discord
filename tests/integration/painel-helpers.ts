// Apoio dos testes do painel: uma segunda loja (cliente) num schema de teste próprio, o painel ligado numa
// porta qualquer, login com o Discord simulado e acesso às lojas definido pelo teste.
import { execSync } from "node:child_process";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import type { Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createPrismaClient } from "../../src/database/client.js";
import type { PrismaClient } from "../../src/generated/prisma/client.js";
import type { AccessResolver } from "../../src/painel/access.js";
import type { DiscordOAuth } from "../../src/painel/auth/oauth.js";
import type { PainelDeps } from "../../src/painel/context.js";
import { createPainelServer } from "../../src/painel/server.js";
import type { StaffLevel } from "../../src/modules/staff/staff-access.js";
import { setClientsDir } from "../../src/modules/tenants/tenant-registry.js";
import { resetDatabase } from "./helpers.js";

export const PAINEL_URL = "http://localhost:8090";
const migrated = new Set<string>();

/** Loja de cliente "lojab" num schema de teste vizinho ao atual (loja_test..._lojab), já migrado e limpo. */
export async function prepareClientStore(id = "lojab", info: Record<string, unknown> = {}): Promise<{ db: PrismaClient; url: string }> {
  const base = new URL(process.env.DATABASE_URL!);
  const schema = `${base.searchParams.get("schema")}_${id.replace(/-/g, "_")}`;
  const url = new URL(base);
  url.searchParams.set("schema", schema);
  if (!migrated.has(schema)) {
    execSync("npx prisma migrate deploy", { stdio: "ignore", env: { ...process.env, DATABASE_URL: url.toString() } });
    migrated.add(schema);
  }
  const dir = mkdtempSync(join(tmpdir(), "kernyx-painel-"));
  mkdirSync(join(dir, id));
  writeFileSync(join(dir, id, "cliente.json"), JSON.stringify({ id, nome: "Loja B", modulos: ["loja"], ativo: true, ...info }));
  writeFileSync(
    join(dir, id, ".env"),
    `DATABASE_URL=${url.toString()}\nDISCORD_TOKEN=${"y".repeat(70)}\nDISCORD_GUILD_ID=100000000000000777\nTENANT_ID=${id}\n`,
  );
  setClientsDir(dir);
  const db = createPrismaClient(url.toString(), { max: 2 });
  await resetDatabase(db);
  return { db, url: url.toString() };
}

/** Acesso às lojas definido pelo teste: "usuário:loja" → nível. */
export function fakeAccess(levels: Record<string, StaffLevel>): AccessResolver & { calls: { user: string; store: string; fresh: boolean }[] } {
  const calls: { user: string; store: string; fresh: boolean }[] = [];
  return {
    calls,
    async levelFor(userId, store, options) {
      calls.push({ user: userId, store: store.id, fresh: Boolean(options?.fresh) });
      return levels[`${userId}:${store.id}`] ?? null;
    },
  };
}

/** Discord simulado do login: qualquer código vira a pessoa definida no teste. */
export function fakeOAuth(user: { id: string; username: string }): DiscordOAuth & { lastVerifier: string | null } {
  const oauth = {
    lastVerifier: null as string | null,
    authorizeUrl: ({ state, codeChallenge }: { state: string; codeChallenge: string }) =>
      `https://discord.com/oauth2/authorize?state=${encodeURIComponent(state)}&code_challenge=${codeChallenge}&code_challenge_method=S256`,
    exchange: async ({ codeVerifier }: { code: string; codeVerifier: string }) => {
      oauth.lastVerifier = codeVerifier;
      return { id: user.id, username: user.username, avatar: null };
    },
  };
  return oauth;
}

export interface Painel {
  base: string;
  server: Server;
  close(): Promise<void>;
}

export async function startPainel(deps: Partial<PainelDeps> & Pick<PainelDeps, "access">): Promise<Painel> {
  const server = createPainelServer({
    config: { url: PAINEL_URL, secure: false, operators: [] },
    oauth: null,
    central: true,
    ...deps,
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  return { base, server, close: () => new Promise<void>((resolve) => server.close(() => resolve())) };
}

/** Faz o login completo (entrar → Discord simulado → volta) e devolve o cookie da sessão. */
export async function loginAs(painel: Painel): Promise<string> {
  const start = await fetch(`${painel.base}/entrar`, { redirect: "manual" });
  const state = new URL(start.headers.get("location")!).searchParams.get("state")!;
  const back = await fetch(`${painel.base}/entrar/retorno?code=codigo&state=${encodeURIComponent(state)}`, {
    redirect: "manual",
    headers: { cookie: loginCookieFrom(start) },
  });
  return back.headers.getSetCookie().find((c) => c.startsWith("kx_sessao="))!.split(";")[0]!;
}

/** O cookie da entrada que o painel põe no navegador ao mandar para o Discord (a volta precisa dele). */
export function loginCookieFrom(start: Response): string {
  return start.headers.getSetCookie().find((c) => c.startsWith("kx_entrada="))!.split(";")[0]!;
}

/** O token contra formulários falsos que a página entrega (lido do HTML). */
export async function csrfFrom(painel: Painel, cookie: string, path = "/lojas"): Promise<string> {
  const page = await (await fetch(`${painel.base}${path}`, { headers: { cookie } })).text();
  return /name="_csrf" value="([^"]+)"/.exec(page)![1]!;
}

export function postForm(painel: Painel, path: string, cookie: string | null, fields: Record<string, string>, headers: Record<string, string> = {}) {
  return fetch(`${painel.base}${path}`, {
    method: "POST",
    redirect: "manual",
    headers: { "content-type": "application/x-www-form-urlencoded", ...(cookie ? { cookie } : {}), ...headers },
    body: new URLSearchParams(fields).toString(),
  });
}
