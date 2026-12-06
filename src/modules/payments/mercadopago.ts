// Cliente da API do Mercado Pago (Brasil), com só o que o Kernyx usa:
//  - OAuth: o dono da loja autoriza a conta dele, sem copiar token nenhum (180 dias, renovável);
//  - API Orders: cria a cobrança PIX de cada pedido, consulta, cancela e reembolsa;
//  - avisos (webhooks): confere a assinatura x-signature.
// Documentação: https://www.mercadopago.com.br/developers/pt/docs (OAuth, Checkout API via Orders, Webhooks).
// Nada aqui guarda segredos: quem chama passa o acesso da conta certa em cada operação.
import { createHash, createHmac } from "node:crypto";
import { safeEqual } from "../../lib/crypto.js";

export const MP_API = "https://api.mercadopago.com";
export const MP_AUTH = "https://auth.mercadopago.com/authorization";
const TIMEOUT_MS = 15_000;

/**
 * Tipos de erro:
 *  - auth: acesso inválido, vencido ou revogado (precisa conectar de novo);
 *  - temporary: rede, limite de requisições ou erro do Mercado Pago (tentar de novo depois);
 *  - not_found: o recurso não existe NESTA conta (também é o que acontece com pedido de outra conta);
 *  - rejected: o Mercado Pago recusou o pedido (dados inválidos, conta sem chave PIX...).
 */
export type MercadoPagoErrorKind = "auth" | "temporary" | "not_found" | "rejected";

export class MercadoPagoError extends Error {
  constructor(
    readonly kind: MercadoPagoErrorKind,
    message: string,
    readonly status: number | null = null,
  ) {
    super(message);
    this.name = "MercadoPagoError";
  }
}

type Fetch = typeof fetch;
let fetcher: Fetch = (...args) => fetch(...args);

/** Troca o fetch (usado nos testes para simular o Mercado Pago). */
export function setMercadoPagoFetch(fn: Fetch | null): void {
  fetcher = fn ?? ((...args) => fetch(...args));
}

/** Resume a resposta de erro sem copiar dados sensíveis (só mensagem e código). */
function describeError(body: unknown): string {
  if (!body || typeof body !== "object") return "";
  const data = body as { message?: unknown; error?: unknown; errors?: { message?: unknown; code?: unknown }[] };
  const first = Array.isArray(data.errors) ? data.errors[0] : undefined;
  return [first?.code, first?.message, data.message, data.error].filter((v) => typeof v === "string").join(" · ").slice(0, 300);
}

async function request<T>(
  method: "GET" | "POST",
  path: string,
  options: { token?: string; body?: unknown; idempotencyKey?: string; headers?: Record<string, string> } = {},
): Promise<T> {
  const headers: Record<string, string> = { accept: "application/json", ...options.headers };
  if (options.token) headers.authorization = `Bearer ${options.token}`;
  if (options.body !== undefined) headers["content-type"] = "application/json";
  if (options.idempotencyKey) headers["x-idempotency-key"] = options.idempotencyKey;

  let response: Response;
  try {
    response = await fetcher(`${MP_API}${path}`, {
      method,
      headers,
      body: options.body === undefined ? undefined : JSON.stringify(options.body),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
  } catch (err) {
    throw new MercadoPagoError("temporary", `Sem resposta do Mercado Pago (${err instanceof Error ? err.name : "erro de rede"}).`);
  }

  const text = await response.text();
  let body: unknown = null;
  try {
    body = text ? JSON.parse(text) : null;
  } catch {
    body = null;
  }
  if (response.ok) return body as T;

  const detail = describeError(body);
  const suffix = detail ? `: ${detail}` : "";
  if (response.status === 401 || response.status === 403) {
    throw new MercadoPagoError("auth", `O Mercado Pago recusou o acesso (${response.status})${suffix}`, response.status);
  }
  if (response.status === 404) throw new MercadoPagoError("not_found", `Não encontrado no Mercado Pago${suffix}`, 404);
  if (response.status === 429 || response.status >= 500) {
    throw new MercadoPagoError("temporary", `Mercado Pago indisponível no momento (${response.status})${suffix}`, response.status);
  }
  throw new MercadoPagoError("rejected", `O Mercado Pago recusou a operação (${response.status})${suffix}`, response.status);
}

// ---------------------------------------------------------------------
// Valores
// ---------------------------------------------------------------------

/** 3990 → "39.90" (a API Orders recebe valores como texto). */
export function centsToAmount(cents: number): string {
  if (!Number.isSafeInteger(cents) || cents <= 0) throw new Error("Valor inválido.");
  return (cents / 100).toFixed(2);
}

/** "39.90" (ou 39.9) → 3990. null se não for um valor válido. */
export function amountToCents(value: unknown): number | null {
  const text = typeof value === "number" ? value.toFixed(2) : typeof value === "string" ? value.trim() : "";
  if (!/^\d+(\.\d{1,2})?$/.test(text)) return null;
  const [int = "0", dec = ""] = text.split(".");
  return Number(int) * 100 + Number(dec.padEnd(2, "0"));
}

/** Prazo do PIX em formato ISO 8601 (ex.: P1DT2H30M), entre 30 minutos e 30 dias. */
export function pixExpiration(expiresAt: Date, now = new Date()): string {
  const minutes = Math.min(30 * 24 * 60, Math.max(30, Math.ceil((expiresAt.getTime() - now.getTime()) / 60_000)));
  const days = Math.floor(minutes / 1440);
  const hours = Math.floor((minutes % 1440) / 60);
  const rest = minutes % 60;
  return `P${days > 0 ? `${days}D` : ""}T${hours > 0 ? `${hours}H` : ""}${rest > 0 || (days === 0 && hours === 0) ? `${rest}M` : ""}`.replace(/T$/, "");
}

// ---------------------------------------------------------------------
// Cobranças PIX (API Orders)
// ---------------------------------------------------------------------

export interface MpPaymentMethod {
  id?: string;
  type?: string;
  qr_code?: string;
  qr_code_base64?: string;
  ticket_url?: string;
}

export interface MpOrder {
  id: string;
  status?: string;
  status_detail?: string;
  total_amount?: string;
  total_paid_amount?: string;
  external_reference?: string;
  currency?: string;
  country_code?: string;
  transactions?: { payments?: { id?: string; status?: string; status_detail?: string; amount?: string; payment_method?: MpPaymentMethod }[] };
}

/** Resumo de uma cobrança no Mercado Pago, já traduzido para o que o Kernyx precisa. */
export interface PixCharge {
  orderId: string;
  paymentId: string | null;
  status: string;
  statusDetail: string;
  /** Situação para o pedido: pago, esperando, encerrado sem pagar ou devolvido. */
  outcome: ChargeOutcome;
  amountCents: number | null;
  externalReference: string | null;
  /** "PIX copia e cola" desta cobrança (o QR code é o mesmo texto). */
  qrCode: string | null;
  ticketUrl: string | null;
  currencyOk: boolean;
}

export type ChargeOutcome = "paid" | "pending" | "closed" | "refunded" | "unknown";

/** Tradução dos status da API Orders (Status da order, documentação oficial). */
export function chargeOutcome(status: string | undefined, detail: string | undefined): ChargeOutcome {
  switch (status) {
    case "processed":
      return detail === "accredited" || detail === "partially_refunded" ? "paid" : "unknown";
    case "created":
    case "action_required":
    case "processing":
      return "pending";
    case "canceled":
    case "expired":
    case "failed":
      return "closed";
    case "refunded":
    case "charged_back":
      return "refunded";
    default:
      return "unknown";
  }
}

export function toCharge(order: MpOrder): PixCharge {
  const payment = order.transactions?.payments?.[0];
  const status = order.status ?? "";
  const statusDetail = order.status_detail ?? "";
  return {
    orderId: order.id,
    paymentId: payment?.id ?? null,
    status,
    statusDetail,
    outcome: chargeOutcome(status, statusDetail),
    amountCents: amountToCents(order.total_amount),
    externalReference: order.external_reference ?? null,
    qrCode: payment?.payment_method?.qr_code ?? null,
    ticketUrl: payment?.payment_method?.ticket_url ?? null,
    // A conta é brasileira: a API não manda moeda em todo lugar, então aceitamos BRL ou o país BRA.
    currencyOk: (order.currency ?? "BRL") === "BRL" && (order.country_code ?? "BRA") === "BRA",
  };
}

export interface CreatePixInput {
  /** Identificador do pedido no Kernyx (volta em external_reference). */
  externalReference: string;
  amountCents: number;
  /** E-mail do pagador (a API exige um e-mail). */
  payerEmail: string;
  expiresAt: Date;
  /** Mesma chave = mesma cobrança, mesmo se a requisição for repetida. */
  idempotencyKey: string;
}

export async function createPixCharge(token: string, input: CreatePixInput, now = new Date()): Promise<PixCharge> {
  const amount = centsToAmount(input.amountCents);
  const order = await request<MpOrder>("POST", "/v1/orders", {
    token,
    idempotencyKey: input.idempotencyKey,
    body: {
      type: "online",
      processing_mode: "automatic",
      external_reference: input.externalReference,
      total_amount: amount,
      payer: { email: input.payerEmail },
      transactions: {
        payments: [
          {
            amount,
            payment_method: { id: "pix", type: "bank_transfer" },
            expiration_time: pixExpiration(input.expiresAt, now),
          },
        ],
      },
    },
  });
  if (!order?.id) throw new MercadoPagoError("temporary", "Resposta do Mercado Pago sem o número da cobrança.");
  return toCharge(order);
}

export async function getPixCharge(token: string, orderId: string): Promise<PixCharge> {
  return toCharge(await request<MpOrder>("GET", `/v1/orders/${encodeURIComponent(orderId)}`, { token }));
}

/** Cancela uma cobrança que ainda não foi paga (status action_required). */
export async function cancelPixCharge(token: string, orderId: string, idempotencyKey: string): Promise<PixCharge> {
  return toCharge(await request<MpOrder>("POST", `/v1/orders/${encodeURIComponent(orderId)}/cancel`, { token, idempotencyKey }));
}

/** Reembolso total (corpo vazio). Precisa de saldo na conta; PIX pode ficar "em processamento". */
export async function refundPixCharge(token: string, orderId: string, idempotencyKey: string): Promise<PixCharge> {
  return toCharge(await request<MpOrder>("POST", `/v1/orders/${encodeURIComponent(orderId)}/refund`, { token, idempotencyKey, body: {} }));
}

// ---------------------------------------------------------------------
// Conta e OAuth
// ---------------------------------------------------------------------

export interface MpAccount {
  id: string;
  nickname: string | null;
  email: string | null;
  siteId: string | null;
}

/** Quem é a conta deste acesso. Não mexe em dinheiro: serve para testar a conexão. */
export async function getAccount(token: string): Promise<MpAccount> {
  const me = await request<{ id?: number | string; nickname?: string; email?: string; site_id?: string }>("GET", "/users/me", { token });
  if (me?.id === undefined) throw new MercadoPagoError("temporary", "Resposta do Mercado Pago sem o número da conta.");
  return { id: String(me.id), nickname: me.nickname ?? null, email: me.email ?? null, siteId: me.site_id ?? null };
}

/** PKCE (S256): o desafio enviado na autorização e o verificador guardado até a volta. */
export function pkceChallenge(verifier: string): string {
  return createHash("sha256").update(verifier).digest("base64url");
}

export function authorizationUrl(input: { clientId: string; redirectUri: string; state: string; codeVerifier: string }): string {
  const url = new URL(MP_AUTH);
  url.search = new URLSearchParams({
    client_id: input.clientId,
    response_type: "code",
    platform_id: "mp",
    state: input.state,
    redirect_uri: input.redirectUri,
    code_challenge: pkceChallenge(input.codeVerifier),
    code_challenge_method: "S256",
  }).toString();
  return url.toString();
}

export interface OAuthTokens {
  accessToken: string;
  refreshToken: string | null;
  /** Quando o acesso vence (o Mercado Pago informa em segundos; padrão de 180 dias). */
  expiresAt: Date;
  accountId: string | null;
  scope: string | null;
  liveMode: boolean | null;
}

interface TokenResponse {
  access_token?: string;
  refresh_token?: string;
  expires_in?: number;
  user_id?: number | string;
  scope?: string;
  live_mode?: boolean;
}

function toTokens(data: TokenResponse, now: Date): OAuthTokens {
  if (!data?.access_token) throw new MercadoPagoError("rejected", "O Mercado Pago não devolveu o acesso.");
  const seconds = typeof data.expires_in === "number" && data.expires_in > 0 ? data.expires_in : 180 * 86_400;
  return {
    accessToken: data.access_token,
    refreshToken: data.refresh_token ?? null,
    expiresAt: new Date(now.getTime() + seconds * 1000),
    accountId: data.user_id === undefined ? null : String(data.user_id),
    scope: data.scope ?? null,
    liveMode: typeof data.live_mode === "boolean" ? data.live_mode : null,
  };
}

/** Troca o código da volta da autorização (vale 10 minutos, uso único) pelo acesso. */
export async function exchangeAuthorizationCode(
  input: { clientId: string; clientSecret: string; code: string; redirectUri: string; codeVerifier: string },
  now = new Date(),
): Promise<OAuthTokens> {
  const data = await request<TokenResponse>("POST", "/oauth/token", {
    body: {
      client_id: input.clientId,
      client_secret: input.clientSecret,
      grant_type: "authorization_code",
      code: input.code,
      redirect_uri: input.redirectUri,
      code_verifier: input.codeVerifier,
    },
  });
  return toTokens(data, now);
}

/** Renova o acesso. O Mercado Pago troca também o refresh_token: guarde os dois de novo. */
export async function refreshAccessToken(
  input: { clientId: string; clientSecret: string; refreshToken: string },
  now = new Date(),
): Promise<OAuthTokens> {
  const data = await request<TokenResponse>("POST", "/oauth/token", {
    body: { client_id: input.clientId, client_secret: input.clientSecret, grant_type: "refresh_token", refresh_token: input.refreshToken },
  });
  return toTokens(data, now);
}

// ---------------------------------------------------------------------
// Avisos (webhooks)
// ---------------------------------------------------------------------

/** Idade máxima de um aviso assinado (aviso antigo reenviado é recusado; a conferência periódica cobre). */
export const WEBHOOK_MAX_AGE_MS = 15 * 60_000;

/**
 * Confere o cabeçalho x-signature ("ts=...,v1=..."): HMAC-SHA256 do texto
 * "id:{data.id};request-id:{x-request-id};ts:{ts};" com a assinatura secreta do aplicativo.
 * Partes ausentes ficam de fora do texto, como na documentação. O `ts` (em segundos ou
 * milissegundos) precisa ser recente: um aviso capturado não serve para ser reenviado depois.
 */
export function verifyWebhookSignature(input: {
  secret: string;
  signatureHeader: string | null | undefined;
  requestId: string | null | undefined;
  dataId: string | null | undefined;
  now?: number;
}): boolean {
  if (!input.signatureHeader) return false;
  const parts = Object.fromEntries(
    input.signatureHeader.split(",").map((part) => {
      const [key = "", ...value] = part.split("=");
      return [key.trim(), value.join("=").trim()];
    }),
  );
  const ts = parts.ts;
  const v1 = parts.v1;
  if (!ts || !v1 || !/^\d+$/.test(ts)) return false;
  const signedAt = ts.length > 11 ? Number(ts) : Number(ts) * 1000;
  if (Math.abs((input.now ?? Date.now()) - signedAt) > WEBHOOK_MAX_AGE_MS) return false;
  // O id alfanumérico vem em minúsculas no texto assinado.
  const id = input.dataId ? input.dataId.toLowerCase() : null;
  const manifest = `${id ? `id:${id};` : ""}${input.requestId ? `request-id:${input.requestId};` : ""}ts:${ts};`;
  const expected = createHmac("sha256", input.secret).update(manifest).digest("hex");
  return safeEqual(expected, v1.toLowerCase());
}
