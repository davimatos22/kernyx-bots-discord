// Painel, Fase 1: login com o Discord (state de uso único e PKCE), sessão (cookie HttpOnly, só o hash no
// banco, sair e sair de todos), token contra formulários falsos, isolamento entre lojas e loja só leitura.
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { prisma } from "../../src/database/client.js";
import { sha256 } from "../../src/lib/crypto.js";
import type { PrismaClient } from "../../src/generated/prisma/client.js";
import { AccessUnavailableError, BotNotInGuildError } from "../../src/painel/access.js";
import { hasDatabase, resetDatabase } from "./helpers.js";
import { csrfFrom, fakeAccess, fakeOAuth, loginAs, loginCookieFrom, type Painel, postForm, prepareClientStore, startPainel } from "./painel-helpers.js";

const ANA = { id: "300000000000000101", username: "Ana" };

describe.skipIf(!hasDatabase)("painel: entrada, sessão e isolamento", () => {
  let painel: Painel;
  let lojab: PrismaClient;
  let oauth: ReturnType<typeof fakeOAuth>;
  let access: ReturnType<typeof fakeAccess>;

  beforeAll(async () => {
    ({ db: lojab } = await prepareClientStore("lojab"));
  }, 120_000);
  beforeEach(async () => {
    await resetDatabase();
    await resetDatabase(lojab);
    oauth = fakeOAuth(ANA);
    // Ana é administradora da central e não é de nenhuma outra loja.
    access = fakeAccess({ [`${ANA.id}:kernyx`]: "admin" });
    painel = await startPainel({ oauth, access });
  });
  afterAll(async () => {
    await painel?.close();
    await resetDatabase(lojab);
    await lojab.$disconnect();
    await resetDatabase();
    await prisma.$disconnect();
  });

  it("cookie estragado vale como sem sessão (não derruba a página)", async () => {
    const home = await fetch(`${painel.base}/`, { headers: { cookie: "kx_sessao=%E0%A4%A" } });
    expect(home.status).toBe(200);
    expect(await home.text()).toContain("Entrar com o Discord");
    const back = await fetch(`${painel.base}/entrar/retorno?code=x&state=y`, { headers: { cookie: "kx_entrada=%E0%A4%A" } });
    expect(back.status).toBe(400);
  });

  it("sem sessão, mostra a entrada; /lojas manda para a entrada", async () => {
    const home = await fetch(`${painel.base}/`);
    expect(home.status).toBe(200);
    expect(await home.text()).toContain("Entrar com o Discord");
    const lojas = await fetch(`${painel.base}/lojas`, { redirect: "manual" });
    expect(lojas.status).toBe(303);
    expect(lojas.headers.get("location")).toBe("/?voltar=%2Flojas");
  });

  it("entrar: leva ao Discord com state e PKCE S256; a volta cria a sessão com cookie HttpOnly e só o hash no banco", async () => {
    const start = await fetch(`${painel.base}/entrar`, { redirect: "manual" });
    expect(start.status).toBe(303);
    const location = new URL(start.headers.get("location")!);
    const state = location.searchParams.get("state")!;
    expect(state.length).toBeGreaterThan(30);
    expect(location.searchParams.get("code_challenge_method")).toBe("S256");
    const back = await fetch(`${painel.base}/entrar/retorno?code=x&state=${encodeURIComponent(state)}`, { redirect: "manual", headers: { cookie: loginCookieFrom(start) } });
    expect(back.status).toBe(303);
    expect(back.headers.get("location")).toBe("/lojas");
    const cookie = back.headers.getSetCookie().find((c) => c.startsWith("kx_sessao="))!;
    expect(cookie).toMatch(/^kx_sessao=/);
    expect(cookie).toMatch(/HttpOnly/);
    expect(cookie).toMatch(/SameSite=Lax/);
    expect(cookie).not.toMatch(/Secure/); // localhost sem HTTPS
    // O desafio enviado ao Discord é o SHA-256 do verificador usado na troca do código.
    expect(location.searchParams.get("code_challenge")).toBe(sha256(oauth.lastVerifier!));
    const token = decodeURIComponent(cookie.split(";")[0]!.split("=")[1]!);
    const session = await prisma.dashboardSession.findFirstOrThrow();
    expect(session.tokenHash).toBe(sha256(token));
    expect(session.tokenHash).not.toBe(token);
    expect(session.discordUserId).toBe(ANA.id);
  });

  it("volta do Discord com erro: cancelar é cancelar; outra recusa mostra o motivo curto (e nada de texto de fora)", async () => {
    const cancel = await fetch(`${painel.base}/entrar/retorno?error=access_denied&state=x`);
    expect(cancel.status).toBe(400);
    expect(await cancel.text()).toMatch(/Você cancelou a entrada/);
    const refused = await fetch(`${painel.base}/entrar/retorno?error=invalid_scope&error_description=bad&state=x`);
    expect(refused.status).toBe(400);
    const text = await refused.text();
    expect(text).toMatch(/motivo: invalid_scope/);
    expect(text).not.toMatch(/cancelou/);
    const strange = await (await fetch(`${painel.base}/entrar/retorno?error=${encodeURIComponent("<b>oi</b>")}`)).text();
    expect(strange).toMatch(/motivo: desconhecido/);
    expect(strange).not.toContain("<b>oi");
    expect(await prisma.dashboardSession.count()).toBe(0);
  });

  it("com https (produção atrás do proxy), os cookies da entrada e da sessão saem com Secure", async () => {
    const https = await startPainel({ oauth, access, config: { url: "https://painel.exemplo.com", secure: true, operators: [] } });
    try {
      const start = await fetch(`${https.base}/entrar`, { redirect: "manual" });
      expect(start.headers.getSetCookie().find((c) => c.startsWith("kx_entrada="))).toMatch(/; Secure/);
      const state = new URL(start.headers.get("location")!).searchParams.get("state")!;
      const back = await fetch(`${https.base}/entrar/retorno?code=x&state=${encodeURIComponent(state)}`, { redirect: "manual", headers: { cookie: loginCookieFrom(start) } });
      expect(back.headers.getSetCookie().find((c) => c.startsWith("kx_sessao="))).toMatch(/HttpOnly.*; Secure|; Secure.*HttpOnly/);
    } finally {
      await https.close();
    }
  });

  it("o mesmo link de volta não serve duas vezes (state de uso único)", async () => {
    const start = await fetch(`${painel.base}/entrar`, { redirect: "manual" });
    const state = new URL(start.headers.get("location")!).searchParams.get("state")!;
    const headers = { cookie: loginCookieFrom(start) };
    await fetch(`${painel.base}/entrar/retorno?code=x&state=${encodeURIComponent(state)}`, { redirect: "manual", headers });
    const again = await fetch(`${painel.base}/entrar/retorno?code=x&state=${encodeURIComponent(state)}`, { redirect: "manual", headers });
    expect(again.status).toBe(400);
    expect(await again.text()).toMatch(/já foi usado ou venceu/);
    expect(await prisma.dashboardSession.count()).toBe(1);
  });

  it("a volta do Discord só vale no navegador que começou a entrada (ninguém entra na conta de outra pessoa com um link)", async () => {
    const start = await fetch(`${painel.base}/entrar`, { redirect: "manual" });
    const state = new URL(start.headers.get("location")!).searchParams.get("state")!;
    expect(start.headers.getSetCookie().join(";")).toMatch(/kx_entrada=.*HttpOnly/);
    // Outro navegador (sem o cookie da entrada) abrindo o link de volta: recusado, sem sessão.
    const other = await fetch(`${painel.base}/entrar/retorno?code=x&state=${encodeURIComponent(state)}`, { redirect: "manual" });
    expect(other.status).toBe(400);
    expect(await other.text()).toMatch(/Comece a entrada de novo/);
    expect(await prisma.dashboardSession.count()).toBe(0);
  });

  it("loja que não deu para conferir não aparece pelo nome em Minhas lojas; bot fora do servidor diz isso ao abrir a loja", async () => {
    const other = await startPainel({
      oauth,
      access: {
        async levelFor(_user, store) {
          if (store.id === "lojab") throw new BotNotInGuildError();
          throw new AccessUnavailableError();
        },
      },
    });
    try {
      const cookie = await loginAs(other);
      const page = await (await fetch(`${other.base}/lojas`, { headers: { cookie } })).text();
      expect(page).not.toContain("Loja B");
      expect(page).toMatch(/Uma loja não pôde ser conferida: o Discord não respondeu agora/);
      expect(page).toMatch(/Uma loja não pôde ser conferida: o bot não está no servidor da loja/);
      const store = await fetch(`${other.base}/loja/lojab`, { headers: { cookie } });
      expect(store.status).toBe(503);
      expect(await store.text()).toContain("O bot não está no servidor da loja");
    } finally {
      await other.close();
    }
  });

  it("/lojas mostra só as lojas em que a pessoa é da equipe", async () => {
    const cookie = await loginAs(painel);
    const page = await (await fetch(`${painel.base}/lojas`, { headers: { cookie } })).text();
    expect(page).toContain("Kernyx (loja oficial)");
    expect(page).not.toContain("Loja B");
  });

  it("isolamento: quem é de uma loja não abre outra, nem trocando o id na URL", async () => {
    const cookie = await loginAs(painel);
    expect((await fetch(`${painel.base}/loja/kernyx`, { headers: { cookie } })).status).toBe(200);
    const other = await fetch(`${painel.base}/loja/lojab`, { headers: { cookie } });
    expect(other.status).toBe(403);
    expect(await other.text()).not.toContain("Faturamento");
    expect((await fetch(`${painel.base}/loja/nao-existe`, { headers: { cookie } })).status).toBe(404);
    expect((await fetch(`${painel.base}/loja/..%2F..%2Fetc`, { headers: { cookie } })).status).toBe(404);
  });

  it("quem não é da equipe de nenhuma loja recebe 403 na loja", async () => {
    access = fakeAccess({});
    await painel.close();
    painel = await startPainel({ oauth, access });
    const cookie = await loginAs(painel);
    expect((await fetch(`${painel.base}/loja/kernyx`, { headers: { cookie } })).status).toBe(403);
  });

  it("ação sem token CSRF, com token errado ou de outra origem é recusada; com o token certo, sair encerra a sessão", async () => {
    const cookie = await loginAs(painel);
    const csrf = await csrfFrom(painel, cookie);
    expect((await postForm(painel, "/sair", cookie, {})).status).toBe(403);
    expect((await postForm(painel, "/sair", cookie, { _csrf: "falso" })).status).toBe(403);
    expect((await postForm(painel, "/sair", cookie, { _csrf: csrf }, { origin: "https://site-malicioso.example" })).status).toBe(403);
    expect((await postForm(painel, "/sair", cookie, { _csrf: csrf }, { origin: "null" })).status).toBe(403);
    expect((await prisma.dashboardSession.findFirstOrThrow()).revokedAt).toBeNull();

    const out = await postForm(painel, "/sair", cookie, { _csrf: csrf }, { origin: "http://localhost:8090" });
    expect(out.status).toBe(303);
    expect(out.headers.get("set-cookie")).toMatch(/Max-Age=0/);
    expect((await prisma.dashboardSession.findFirstOrThrow()).revokedAt).not.toBeNull();
    // Depois de sair, o mesmo cookie não abre nada nem aceita ações.
    expect((await fetch(`${painel.base}/lojas`, { headers: { cookie }, redirect: "manual" })).status).toBe(303);
    expect((await postForm(painel, "/sair", cookie, { _csrf: csrf })).status).toBe(403);
  });

  it("sair de todos os aparelhos encerra todas as sessões da pessoa", async () => {
    const first = await loginAs(painel);
    const second = await loginAs(painel);
    const csrf = await csrfFrom(painel, second);
    expect((await postForm(painel, "/sair/todos", second, { _csrf: csrf })).status).toBe(303);
    expect(await prisma.dashboardSession.count({ where: { revokedAt: null } })).toBe(0);
    expect((await fetch(`${painel.base}/lojas`, { headers: { cookie: first }, redirect: "manual" })).status).toBe(303);
  });

  it("sessão vencida não vale", async () => {
    const cookie = await loginAs(painel);
    await prisma.dashboardSession.updateMany({ data: { expiresAt: new Date(Date.now() - 1000) } });
    expect((await fetch(`${painel.base}/lojas`, { headers: { cookie }, redirect: "manual" })).status).toBe(303);
  });

  it("loja suspensa: mostra o aviso e não aceita ações; a visão geral não mostra a chave PIX", async () => {
    access = fakeAccess({ [`${ANA.id}:lojab`]: "admin" });
    await painel.close();
    painel = await startPainel({ oauth, access });
    await lojab.setting.createMany({
      data: [
        { key: "licenses", value: { kex: "2099-01-01T00:00:00.000Z", suspended: { reason: "Venda de conteúdo proibido", at: new Date().toISOString() }, updatedAt: new Date().toISOString() } },
        { key: "pixKey", value: "chave-pix-secreta@exemplo.com" },
      ],
    });
    const cookie = await loginAs(painel);
    const page = await fetch(`${painel.base}/loja/lojab`, { headers: { cookie } });
    expect(page.status).toBe(200);
    const body = await page.text();
    expect(body).toContain("suspendeu a loja");
    expect(body).toContain("Venda de conteúdo proibido");
    expect(body).not.toContain("chave-pix-secreta");
    const csrf = /name="_csrf" value="([^"]+)"/.exec(body)![1]!;
    const action = await postForm(painel, "/loja/lojab/acao", cookie, { _csrf: csrf, tipo: "order.approve" });
    expect(action.status).toBe(403);
    expect(await action.text()).toMatch(/só para leitura/);
  });

  it("toda página sai com CSP sem scripts de fora, sem cache e sem iframe", async () => {
    const res = await fetch(`${painel.base}/`);
    expect(res.headers.get("content-security-policy")).toMatch(/script-src 'self'/);
    expect(res.headers.get("content-security-policy")).toMatch(/frame-ancestors 'none'/);
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect(res.headers.get("x-frame-options")).toBe("DENY");
    // Com "no-referrer" o navegador manda Origin: null nos formulários e todo POST seria recusado.
    expect(res.headers.get("referrer-policy")).toBe("same-origin");
    const css = await fetch(`${painel.base}/static/app.css`);
    expect(css.status).toBe(200);
    expect((await fetch(`${painel.base}/static/../.env`)).status).toBe(404);
  });
});
