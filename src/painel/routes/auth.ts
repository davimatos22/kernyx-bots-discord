// Entrar e sair: login com o Discord e encerramento de sessões.
import { safeEqual } from "../../lib/crypto.js";
import { logger } from "../../lib/logger.js";
import { finishLogin, pkceChallenge, safeReturnTo, startLogin } from "../auth/oauth.js";
import { clearedSessionCookie, createSession, type DiscordIdentity, readCookie, revokeAllSessions, revokeSession, sessionCookie } from "../auth/session.js";
import { type LoggedContext, type PainelContext, PainelError } from "../context.js";
import { redirect, send } from "../respond.js";
import { loginPage } from "../views/pages.js";

export async function home(ctx: PainelContext): Promise<void> {
  if (ctx.session) return redirect(ctx.res, "/lojas");
  send(ctx.res, 200, loginPage({ enabled: Boolean(ctx.deps.oauth), returnTo: safeReturnTo(ctx.url.searchParams.get("voltar")) }));
}

/** O `state` também fica num cookie deste navegador: a volta só vale no navegador que começou a entrada. */
const LOGIN_COOKIE = "kx_entrada";

function loginCookie(state: string, secure: boolean, maxAgeSeconds = 600): string {
  return [`${LOGIN_COOKIE}=${encodeURIComponent(state)}`, "Path=/entrar", "HttpOnly", "SameSite=Lax", `Max-Age=${maxAgeSeconds}`, ...(secure ? ["Secure"] : [])].join("; ");
}

export async function login(ctx: PainelContext): Promise<void> {
  const oauth = ctx.deps.oauth;
  if (!oauth) return send(ctx.res, 503, loginPage({ enabled: false }));
  const { state, codeVerifier } = await startLogin(safeReturnTo(ctx.url.searchParams.get("voltar")), ctx.now);
  redirect(ctx.res, oauth.authorizeUrl({ state, codeChallenge: pkceChallenge(codeVerifier) }), { "set-cookie": loginCookie(state, ctx.deps.config.secure) });
}

/**
 * Texto da volta do Discord com erro. "access_denied" = a pessoa clicou em cancelar; o resto é recusa do
 * Discord (configuração do aplicativo, escopo, Discord fora do ar) e mostra o motivo curto para o suporte.
 */
function loginErrorText(error: string): string {
  if (error === "access_denied") return "Você cancelou a entrada no Discord. Quando quiser, é só tentar de novo.";
  return `O Discord não deixou entrar agora (motivo: ${error}). Tente de novo; se continuar, avise o suporte do Kernyx com esse motivo.`;
}

export async function loginReturn(ctx: PainelContext): Promise<void> {
  const oauth = ctx.deps.oauth;
  if (!oauth) return send(ctx.res, 503, loginPage({ enabled: false }));
  const params = ctx.url.searchParams;
  const cleared = { "set-cookie": loginCookie("", ctx.deps.config.secure, 0) };
  const error = params.get("error");
  if (error !== null) {
    const reason = /^[a-z_]{1,40}$/.test(error) ? error : "desconhecido";
    if (reason !== "access_denied") logger.warn({ reason, description: params.get("error_description")?.slice(0, 200) }, "O Discord recusou a entrada no painel.");
    return send(ctx.res, 400, loginPage({ enabled: true, error: loginErrorText(reason) }), "text/html; charset=utf-8", cleared);
  }
  const code = params.get("code");
  const state = params.get("state");
  if (!code || !state) return send(ctx.res, 400, loginPage({ enabled: true, error: "O Discord não devolveu a autorização. Tente de novo." }));
  const started = readCookie(ctx.req, LOGIN_COOKIE);
  if (!started || !safeEqual(started, state)) {
    return send(ctx.res, 400, loginPage({ enabled: true, error: "Comece a entrada de novo por este navegador (este link de volta não foi aberto aqui)." }), "text/html; charset=utf-8", cleared);
  }
  const pending = await finishLogin(state, ctx.now);
  if (!pending) return send(ctx.res, 400, loginPage({ enabled: true, error: "Esse link de entrada já foi usado ou venceu. Tente de novo." }));

  let identity: DiscordIdentity;
  try {
    identity = await oauth.exchange({ code, codeVerifier: pending.codeVerifier });
  } catch (err) {
    logger.warn({ err }, "Falha no login do painel com o Discord.");
    return send(ctx.res, 502, loginPage({ enabled: true, error: "O Discord não confirmou sua entrada agora. Tente de novo em instantes." }));
  }
  const { token } = await createSession(identity, ctx.now);
  logger.info({ user: identity.id }, "Entrada no painel.");
  redirect(ctx.res, pending.returnTo ?? "/lojas", { "set-cookie": [sessionCookie(token, ctx.deps.config.secure), cleared["set-cookie"]] });
}

export async function logout(ctx: LoggedContext): Promise<void> {
  await revokeSession(ctx.session.id, ctx.now);
  redirect(ctx.res, "/", { "set-cookie": clearedSessionCookie(ctx.deps.config.secure) });
}

export async function logoutEverywhere(ctx: LoggedContext): Promise<void> {
  await revokeAllSessions(ctx.session.discordUserId, ctx.now);
  redirect(ctx.res, "/", { "set-cookie": clearedSessionCookie(ctx.deps.config.secure) });
}

export function requireLogin(ctx: PainelContext): LoggedContext {
  if (!ctx.session || !ctx.csrf) {
    if (ctx.req.method === "GET") {
      redirect(ctx.res, `/?voltar=${encodeURIComponent(ctx.url.pathname + ctx.url.search)}`);
      throw new LoginRedirect();
    }
    throw new PainelError(403, "Sessão encerrada", "Sua sessão acabou. Entre de novo.");
  }
  return ctx as LoggedContext;
}

/** A resposta (ir para a entrada) já foi enviada. */
export class LoginRedirect extends Error {}
