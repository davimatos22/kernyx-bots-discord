// Servidor do painel (dashboard) do Kernyx. Node http puro, como o site: escuta só em 127.0.0.1 e fica
// atrás do proxy com HTTPS na hospedagem. Segurança em todas as respostas: CSP só com o próprio painel
// (e imagens do Discord), sem cache, sem iframe; POST só com sessão, token contra formulários falsos e
// origem certa; limites de requisições por IP e por sessão.
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import { prisma } from "../database/client.js";
import { isAppError } from "../lib/errors.js";
import { logger } from "../lib/logger.js";
import { generateErrorId } from "../utils/codes.js";
import { BodyTooLargeError, clientIp, RateLimiter, readBody } from "../web/http.js";
import { AccessUnavailableError, BotNotInGuildError } from "./access.js";
import { csrfToken, findSession, readCookie, SESSION_COOKIE, verifyCsrf } from "./auth/session.js";
import { type PainelContext, type PainelDeps, PainelError } from "./context.js";
import { routeRequest } from "./routes/index.js";
import { send } from "./respond.js";
import { serveStatic } from "./static.js";
import { messagePage } from "./views/pages.js";

/**
 * Formulários comuns. Os com arquivo (foto, arquivo de entrega até 8 MB, chaves até 1 MB) vão para
 * /loja/:loja/acao/envio e chegam como texto base64, que ocupa um terço a mais.
 */
const MAX_FORM_BYTES = 64 * 1024;
const MAX_UPLOAD_BYTES = 12 * 1024 * 1024;

// ---------------------------------------------------------------------
// Servidor
// ---------------------------------------------------------------------

export function createPainelServer(deps: PainelDeps): Server {
  const ipLimiter = new RateLimiter(300);
  const loginLimiter = new RateLimiter(10);
  const actionLimiter = new RateLimiter(30);
  const expectedOrigin = new URL(deps.config.url).origin;

  return createServer((req, res) => {
    const url = new URL(req.url ?? "/", "http://painel.local");
    const route = `${req.method} ${url.pathname}`;
    const ip = clientIp(req);

    const run = async () => {
      if (req.method === "GET" && serveStatic(res, url.pathname)) return;
      if (route === "GET /saude") {
        const db = await prisma.$queryRaw`SELECT 1`.then(() => true).catch(() => false);
        send(res, db ? 200 : 503, JSON.stringify({ ok: db, banco: db }), "application/json; charset=utf-8");
        return;
      }
      if (!ipLimiter.allow(ip)) throw new PainelError(429, "Muitas tentativas", "Espere um minuto e tente de novo.");
      if ((url.pathname === "/entrar" || url.pathname === "/entrar/retorno") && !loginLimiter.allow(ip)) {
        throw new PainelError(429, "Muitas tentativas", "Espere um minuto e tente entrar de novo.");
      }

      const now = deps.now?.() ?? new Date();
      const session = await findSession(readCookie(req, SESSION_COOKIE), now);
      let form: URLSearchParams | null = null;

      if (req.method === "POST") {
        // Ações só de quem está logado, vindas do próprio painel e com o token da sessão.
        const origin = req.headers.origin;
        if (origin && origin !== expectedOrigin) throw new PainelError(403, "Pedido recusado", "Este pedido não veio do painel. Recarregue a página e tente de novo.");
        if (!session) throw new PainelError(403, "Sessão encerrada", "Sua sessão acabou. Entre de novo.");
        if (!actionLimiter.allow(session.id)) throw new PainelError(429, "Muitas ações seguidas", "Espere um minuto e tente de novo.");
        const max = url.pathname.endsWith("/acao/envio") ? MAX_UPLOAD_BYTES : MAX_FORM_BYTES;
        form = new URLSearchParams(await readBody(req, max));
        const token = form.get("_csrf") ?? (req.headers["x-csrf"] as string | undefined) ?? null;
        if (!verifyCsrf(session.id, token)) {
          throw new PainelError(403, "Pedido recusado", "O formulário venceu ou não veio do painel. Recarregue a página e tente de novo.");
        }
      } else if (req.method !== "GET") {
        throw new PainelError(405, "Método não aceito", "Este endereço não aceita esse tipo de pedido.");
      }

      const ctx: PainelContext = { req, res, url, ip, now, deps, session, csrf: session ? csrfToken(session.id) : null, form };
      await routeRequest(ctx);
    };

    run().catch((err: unknown) => handleError(err, req, res, route));
  });
}

function handleError(err: unknown, req: IncomingMessage, res: ServerResponse, route: string): void {
  if (res.headersSent) {
    res.end();
    return;
  }
  const wantsJson = (req.headers.accept ?? "").includes("application/json");
  let status = 500;
  let title = "Algo deu errado";
  let text: string;
  let back: string | null = null;
  if (err instanceof PainelError) {
    status = err.status;
    title = err.title;
    text = err.text;
    back = err.back;
  } else if (err instanceof BodyTooLargeError) {
    status = 413;
    title = "Arquivo grande demais";
    text = "O que você enviou passou do limite. Tente um arquivo menor.";
  } else if (err instanceof BotNotInGuildError) {
    status = 503;
    title = "O bot não está no servidor da loja";
    text = "O bot da loja saiu (ou foi tirado) do servidor dela, então o painel não consegue conferir quem é da equipe. Adicione o bot de novo ao servidor e tente outra vez.";
  } else if (err instanceof AccessUnavailableError) {
    status = 503;
    title = "O Discord não respondeu";
    text = "Não deu para conferir seu acesso agora. Tente de novo em instantes.";
  } else if (isAppError(err)) {
    status = 400;
    title = "Não deu certo";
    text = err.userMessage;
  } else {
    const errorId = generateErrorId();
    logger.error({ err, route, errorId }, "Erro no painel do Kernyx.");
    text = `Tente de novo em instantes. Se continuar, informe o código ${errorId} ao suporte do Kernyx.`;
  }
  if (wantsJson) send(res, status, JSON.stringify({ ok: false, titulo: title, mensagem: text }), "application/json; charset=utf-8");
  else send(res, status, messagePage({ title, text, kind: status >= 500 ? "error" : "info", back }));
}
