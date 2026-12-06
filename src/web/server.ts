// Site do Kernyx: conexão das contas do Mercado Pago (OAuth) e avisos de pagamento (webhooks).
// Fica atrás do proxy com HTTPS da hospedagem (ex.: Caddy). Rotas:
//   GET  /saude        → o site, o banco e os bots da central estão de pé? (503 se algum bot parou de dar sinal)
//   GET  /mp/conectar  → link assinado vindo do Discord → leva ao Mercado Pago para autorizar
//   GET  /mp/retorno   → volta da autorização → guarda o acesso (criptografado) na loja certa
//   POST /mp/webhook   → aviso do Mercado Pago → confere a assinatura, grava e avisa os bots
//
// Segurança: o link de conexão é assinado e vence em 15 minutos; o "state" do OAuth é de uso único
// e preso à loja e à pessoa; o acesso nunca aparece em página nem em log; avisos sem assinatura
// válida são recusados; e um aviso nunca confirma pagamento sozinho (o bot confere na API).
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import { mercadoPagoConfig } from "../config/env.js";
import { isUniqueConstraintError, prisma } from "../database/client.js";
import { decryptSecret, encryptSecret, randomToken, sha256, verifyToken } from "../lib/crypto.js";
import { logger } from "../lib/logger.js";
import { isStale, latestPerProduct, readHeartbeats } from "../modules/tenants/heartbeat.js";
import { AuditType } from "../modules/audit/audit.types.js";
import {
  authorizationUrl,
  exchangeAuthorizationCode,
  getAccount,
  MercadoPagoError,
  verifyWebhookSignature,
} from "../modules/payments/mercadopago.js";
import { saveConnectedAccount } from "../modules/payments/provider.service.js";
import { findTenant, tenantDb, type Tenant } from "../modules/tenants/tenant-registry.js";
import { clientIp, RateLimiter, readBody as readBodyLimited } from "./http.js";
import { page } from "./pages.js";

/** Canal do PostgreSQL por onde o site avisa os bots (o mesmo de src/discord/automatic-payments.ts). */
const NOTICE_CHANNEL = "kernyx_payments";
const STATE_TTL_MS = 15 * 60_000;
const MAX_BODY_BYTES = 64 * 1024;

// ---------------------------------------------------------------------
// Ajudantes HTTP
// ---------------------------------------------------------------------

const SECURITY_HEADERS: Record<string, string> = {
  "content-security-policy": "default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
  "x-content-type-options": "nosniff",
  "x-frame-options": "DENY",
  "referrer-policy": "no-referrer",
  "cache-control": "no-store",
};

function send(res: ServerResponse, status: number, body: string, type = "text/html; charset=utf-8", extra: Record<string, string> = {}): void {
  res.writeHead(status, { ...SECURITY_HEADERS, "content-type": type, ...extra });
  res.end(body);
}

function sendPage(res: ServerResponse, status: number, input: Parameters<typeof page>[0]): void {
  send(res, status, page(input));
}

function sendJson(res: ServerResponse, status: number, data: unknown): void {
  send(res, status, JSON.stringify(data), "application/json; charset=utf-8");
}

function readBody(req: IncomingMessage): Promise<string> {
  return readBodyLimited(req, MAX_BODY_BYTES);
}

// ---------------------------------------------------------------------
// Rotas
// ---------------------------------------------------------------------

interface ConnectLink {
  tenant: string;
  user: string;
  guild: string;
}

function storeTenant(id: string): Tenant | null {
  const tenant = findTenant(id);
  return tenant?.active && tenant.modules.includes("loja") ? tenant : null;
}

async function handleConnect(url: URL, res: ServerResponse): Promise<void> {
  const config = mercadoPagoConfig();
  if (!config?.publicUrl) {
    sendPage(res, 503, { kind: "error", title: "Ainda não disponível", message: "A conexão com o Mercado Pago ainda não foi configurada no Kernyx." });
    return;
  }
  const link = verifyToken<ConnectLink & Record<string, unknown>>(url.searchParams.get("t") ?? "");
  if (!link || typeof link.tenant !== "string" || typeof link.user !== "string" || typeof link.guild !== "string") {
    sendPage(res, 400, {
      kind: "error",
      title: "Link vencido ou inválido",
      message: "Volte ao Discord e clique em Conectar Mercado Pago de novo. Cada link vale 15 minutos.",
    });
    return;
  }
  const tenant = storeTenant(link.tenant);
  if (!tenant) {
    sendPage(res, 404, { kind: "error", title: "Loja não encontrada", message: "Esta loja não está ativa no Kernyx. Fale com o suporte do Kernyx." });
    return;
  }

  const state = randomToken(32);
  const codeVerifier = randomToken(48);
  await prisma.oAuthState.create({
    data: {
      stateHash: sha256(state),
      tenantId: tenant.id,
      discordUserId: link.user,
      guildId: link.guild,
      codeVerifierEnc: encryptSecret(codeVerifier),
      expiresAt: new Date(Date.now() + STATE_TTL_MS),
    },
  });
  await prisma.oAuthState.deleteMany({ where: { expiresAt: { lt: new Date(Date.now() - 86_400_000) } } }).catch(() => undefined);

  const location = authorizationUrl({ clientId: config.clientId, redirectUri: `${config.publicUrl}/mp/retorno`, state, codeVerifier });
  send(res, 302, "", "text/plain", { location });
}

async function handleReturn(url: URL, res: ServerResponse, notify: Notifier): Promise<void> {
  const config = mercadoPagoConfig();
  if (!config?.publicUrl) {
    sendPage(res, 503, { kind: "error", title: "Ainda não disponível", message: "A conexão com o Mercado Pago ainda não foi configurada no Kernyx." });
    return;
  }
  if (url.searchParams.get("error")) {
    sendPage(res, 400, { kind: "info", title: "Conexão cancelada", message: "Nada foi conectado. Se quiser tentar de novo, clique em Conectar Mercado Pago no Discord." });
    return;
  }
  const code = url.searchParams.get("code");
  const state = url.searchParams.get("state");
  if (!code || !state) {
    sendPage(res, 400, { kind: "error", title: "Resposta incompleta", message: "O Mercado Pago não devolveu a autorização. Tente de novo pelo Discord." });
    return;
  }

  // Uso único: só a primeira volta com este state, dentro do prazo, segue.
  const stateHash = sha256(state);
  const now = new Date();
  const claimed = await prisma.oAuthState.updateMany({ where: { stateHash, usedAt: null, expiresAt: { gt: now } }, data: { usedAt: now } });
  const row = claimed.count === 1 ? await prisma.oAuthState.findUnique({ where: { stateHash } }) : null;
  if (!row) {
    sendPage(res, 400, { kind: "error", title: "Link já usado ou vencido", message: "Volte ao Discord e clique em Conectar Mercado Pago de novo." });
    return;
  }
  const tenant = storeTenant(row.tenantId);
  if (!tenant) {
    sendPage(res, 404, { kind: "error", title: "Loja não encontrada", message: "Esta loja não está ativa no Kernyx. Fale com o suporte do Kernyx." });
    return;
  }

  try {
    const tokens = await exchangeAuthorizationCode({
      clientId: config.clientId,
      clientSecret: config.clientSecret,
      code,
      redirectUri: `${config.publicUrl}/mp/retorno`,
      codeVerifier: decryptSecret(row.codeVerifierEnc),
    });
    const account = await getAccount(tokens.accessToken);
    if (tokens.accountId && tokens.accountId !== account.id) throw new MercadoPagoError("rejected", "A conta autorizada não confere.");

    const db = tenantDb(tenant);
    const integration = await saveConnectedAccount(db, { account, tokens, connectedBy: row.discordUserId });
    await db.auditLog
      .create({
        data: {
          type: AuditType.PaymentAccountConnected,
          actorId: row.discordUserId,
          targetType: "payment",
          targetId: integration.id,
          data: { summary: `Conta do Mercado Pago "${account.nickname ?? account.id}" conectada por <@${row.discordUserId}>.` },
        },
      })
      .catch(() => undefined);
    await notify({ topic: "integration", resourceId: integration.id, accountId: account.id, action: "connected", tenant: tenant.id });
    logger.info({ tenant: tenant.id, account: account.id }, "Conta do Mercado Pago conectada.");

    sendPage(res, 200, {
      kind: "ok",
      title: "Conta conectada!",
      message: `A conta ${account.nickname ?? account.id} do Mercado Pago foi ligada à loja.`,
      details: [
        "No Discord, abra /config pagamentos.",
        "Clique em Testar conexão (gera um PIX de R$ 1,00 e cancela na hora, sem cobrar).",
        "Depois clique em Usar Mercado Pago.",
      ],
    });
  } catch (err) {
    logger.warn({ err, tenant: tenant.id }, "Falha ao conectar a conta do Mercado Pago.");
    const message =
      err instanceof MercadoPagoError && err.kind === "temporary"
        ? "O Mercado Pago não respondeu agora. Espere um pouco e tente de novo pelo Discord."
        : "O Mercado Pago não confirmou a conexão. Tente de novo pelo Discord; se continuar, fale com o suporte do Kernyx.";
    sendPage(res, 502, { kind: "error", title: "Não deu para conectar", message });
  }
}

export interface PaymentNoticePayload {
  topic: string;
  resourceId: string;
  accountId: string | null;
  action: string | null;
  tenant?: string;
}

type Notifier = (notice: PaymentNoticePayload) => Promise<void>;

/** Avisa todos os bots (LISTEN/NOTIFY no PostgreSQL). */
const notifyBots: Notifier = async (notice) => {
  await prisma.$executeRaw`SELECT pg_notify(${NOTICE_CHANNEL}, ${JSON.stringify(notice)})`;
};

/**
 * Avisos gravados mas não repassados aos bots (o site caiu entre gravar e avisar): repassa de novo.
 * Os bots conferem tudo na API, então repassar duas vezes não causa nada.
 */
export async function redispatchPendingWebhooks(notify: Notifier = notifyBots, now = new Date()): Promise<number> {
  const pending = await prisma.webhookEvent.findMany({
    where: { dispatchedAt: null, createdAt: { lt: new Date(now.getTime() - 30_000), gt: new Date(now.getTime() - 86_400_000) } },
    orderBy: { createdAt: "asc" },
    take: 50,
  });
  for (const event of pending) {
    await notify({ topic: event.topic, resourceId: event.resourceId, accountId: event.accountId, action: event.action });
    await prisma.webhookEvent.update({ where: { id: event.id }, data: { dispatchedAt: new Date() } });
  }
  return pending.length;
}

async function handleWebhook(req: IncomingMessage, url: URL, res: ServerResponse, notify: Notifier): Promise<void> {
  const config = mercadoPagoConfig();
  if (!config?.webhookSecret) {
    sendJson(res, 503, { ok: false, error: "webhook não configurado" });
    return;
  }
  let body: { action?: string; type?: string; topic?: string; user_id?: number | string; data?: { id?: string | number } } = {};
  try {
    const raw = await readBody(req);
    body = raw ? (JSON.parse(raw) as typeof body) : {};
  } catch {
    sendJson(res, 400, { ok: false });
    return;
  }

  const dataId = url.searchParams.get("data.id") ?? (body.data?.id === undefined ? null : String(body.data.id));
  const topic = url.searchParams.get("type") ?? url.searchParams.get("topic") ?? body.type ?? body.topic ?? null;
  const requestId = (req.headers["x-request-id"] as string | undefined) ?? null;
  const signature = (req.headers["x-signature"] as string | undefined) ?? null;
  if (!verifyWebhookSignature({ secret: config.webhookSecret, signatureHeader: signature, requestId, dataId })) {
    logger.warn({ ip: clientIp(req), topic }, "Aviso do Mercado Pago com assinatura inválida: ignorado.");
    sendJson(res, 401, { ok: false });
    return;
  }
  if (!dataId || !topic) {
    sendJson(res, 200, { ok: true, ignored: true });
    return;
  }

  const accountId = body.user_id === undefined ? null : String(body.user_id);
  const ts = /ts=([^,]+)/.exec(signature ?? "")?.[1] ?? "";
  const dedupeKey = requestId ? `req:${requestId}` : `${topic}:${dataId}:${body.action ?? ""}:${ts}`;
  try {
    const event = await prisma.webhookEvent.create({
      data: {
        dedupeKey,
        topic,
        action: body.action ?? null,
        resourceId: dataId,
        accountId,
        payload: JSON.parse(JSON.stringify(body)),
      },
    });
    await notify({ topic, resourceId: dataId, accountId, action: body.action ?? null });
    await prisma.webhookEvent.update({ where: { id: event.id }, data: { dispatchedAt: new Date() } });
  } catch (err) {
    if (!isUniqueConstraintError(err)) throw err;
    // Aviso repetido (o Mercado Pago reenvia quando não recebe resposta): já foi tratado.
  }
  sendJson(res, 200, { ok: true });
}

// ---------------------------------------------------------------------
// Servidor
// ---------------------------------------------------------------------

export function createWebServer(options: { notify?: Notifier } = {}): Server {
  const notify = options.notify ?? notifyBots;
  const pageLimiter = new RateLimiter(30);
  const webhookLimiter = new RateLimiter(600);

  return createServer((req, res) => {
    const url = new URL(req.url ?? "/", "http://kernyx.local");
    const route = `${req.method} ${url.pathname}`;
    const run = async () => {
      if (route === "GET /saude") {
        const db = await prisma.$queryRaw`SELECT 1`.then(() => true).catch(() => false);
        // Bots desta central que pararam de dar sinal (o monitor externo avisa mesmo com a central fora).
        const stopped = db ? latestPerProduct(await readHeartbeats()).filter((h) => isStale(h)).map((h) => h.product) : [];
        const ok = db && stopped.length === 0;
        sendJson(res, ok ? 200 : 503, { ok, banco: db, parados: stopped });
        return;
      }
      if (route === "POST /mp/webhook") {
        if (!webhookLimiter.allow(clientIp(req))) return sendJson(res, 429, { ok: false });
        return handleWebhook(req, url, res, notify);
      }
      if (route === "GET /mp/conectar" || route === "GET /mp/retorno") {
        if (!pageLimiter.allow(`${clientIp(req)}:${url.pathname}`)) {
          return sendPage(res, 429, { kind: "error", title: "Muitas tentativas", message: "Espere um minuto e tente de novo." });
        }
        return url.pathname === "/mp/conectar" ? handleConnect(url, res) : handleReturn(url, res, notify);
      }
      sendPage(res, 404, { kind: "info", title: "Página não encontrada", message: "Este endereço não existe no Kernyx." });
    };
    run().catch((err: unknown) => {
      logger.error({ err, route }, "Erro no site do Kernyx.");
      if (!res.headersSent) sendPage(res, 500, { kind: "error", title: "Algo deu errado", message: "Tente de novo em instantes." });
      else res.end();
    });
  });
}
