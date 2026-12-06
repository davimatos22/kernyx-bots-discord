// "Mercado Pago" de mentira para os testes: responde como a API real (Orders, OAuth e /users/me),
// guarda o estado em memória e deixa simular falhas. Nenhum teste fala com o Mercado Pago de verdade.
import { setMercadoPagoFetch } from "../../src/modules/payments/mercadopago.js";

export interface FakeAccount {
  id: string;
  token: string;
  nickname: string;
  email: string;
}

interface FakeOrder {
  id: string;
  owner: string;
  status: string;
  status_detail: string;
  total_amount: string;
  external_reference: string;
  paymentId: string;
  qrCode: string;
}

export interface FakeCall {
  method: string;
  path: string;
  token: string | null;
  idempotencyKey: string | null;
  body: unknown;
}

export class FakeMercadoPago {
  readonly accounts = new Map<string, FakeAccount>();
  readonly orders = new Map<string, FakeOrder>();
  readonly calls: FakeCall[] = [];
  private readonly byIdempotency = new Map<string, string>();
  private readonly oauthCodes = new Map<string, FakeAccount>();
  /** refresh_token válido de cada conta (o Mercado Pago troca a cada renovação). */
  readonly refreshTokens = new Map<string, string>();
  private seq = 0;
  /** Próximas respostas com erro: "network" (sem resposta) ou um status HTTP. */
  failures: ("network" | number)[] = [];
  /** Para simular cobrança com valor diferente do pedido. */
  totalOverride: string | null = null;
  /** Reembolso recusado (ex.: sem saldo). */
  refundFails = false;

  addAccount(id: string, overrides: Partial<FakeAccount> = {}): FakeAccount {
    const account = { id, token: `APP_USR-token-${id}-${++this.seq}`, nickname: `LOJA${id}`, email: `dono${id}@exemplo.com`, ...overrides };
    this.accounts.set(account.token, account);
    this.refreshTokens.set(id, `TG-refresh-${id}`);
    return account;
  }

  /** Código de autorização (como o que volta na página de retorno do OAuth). */
  authorizationCode(account: FakeAccount): string {
    const code = `TG-code-${++this.seq}`;
    this.oauthCodes.set(code, account);
    return code;
  }

  pay(orderId: string): void {
    const order = this.orders.get(orderId)!;
    order.status = "processed";
    order.status_detail = "accredited";
  }

  expire(orderId: string): void {
    const order = this.orders.get(orderId)!;
    order.status = "expired";
    order.status_detail = "expired";
  }

  install(): this {
    setMercadoPagoFetch(this.fetch);
    return this;
  }

  uninstall(): void {
    setMercadoPagoFetch(null);
  }

  creates(): FakeCall[] {
    return this.calls.filter((c) => c.method === "POST" && c.path === "/v1/orders");
  }

  private json(status: number, body: unknown): Response {
    return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
  }

  private toApi(order: FakeOrder) {
    return {
      id: order.id,
      type: "online",
      status: order.status,
      status_detail: order.status_detail,
      total_amount: this.totalOverride ?? order.total_amount,
      external_reference: order.external_reference,
      country_code: "BRA",
      transactions: {
        payments: [
          {
            id: order.paymentId,
            status: order.status,
            status_detail: order.status_detail,
            amount: order.total_amount,
            payment_method: { id: "pix", type: "bank_transfer", qr_code: order.qrCode, qr_code_base64: "aW1n", ticket_url: `https://mp.test/${order.id}` },
          },
        ],
      },
    };
  }

  readonly fetch = (async (input: string | URL | Request, init?: RequestInit): Promise<Response> => {
    const url = new URL(typeof input === "string" ? input : input instanceof URL ? input.href : input.url);
    const headers = new Headers(init?.headers);
    const token = headers.get("authorization")?.replace(/^Bearer /, "") ?? null;
    const body = init?.body ? JSON.parse(String(init.body)) : undefined;
    const method = init?.method ?? "GET";
    this.calls.push({ method, path: url.pathname, token, idempotencyKey: headers.get("x-idempotency-key"), body });

    const failure = this.failures.shift();
    if (failure === "network") throw new TypeError("fetch failed");
    if (typeof failure === "number") return this.json(failure, { message: "erro simulado" });

    if (url.pathname === "/oauth/token" && method === "POST") {
      if (body.client_id !== "app-teste" || body.client_secret !== "segredo-de-teste") return this.json(401, { message: "invalid client" });
      if (body.grant_type === "authorization_code") {
        const account = this.oauthCodes.get(body.code);
        if (!account || !body.code_verifier) return this.json(400, { message: "invalid_grant" });
        this.oauthCodes.delete(body.code); // uso único
        return this.json(200, {
          access_token: account.token,
          refresh_token: this.refreshTokens.get(account.id),
          expires_in: 15_552_000,
          user_id: Number(account.id),
          scope: "offline_access read write",
          live_mode: true,
        });
      }
      if (body.grant_type === "refresh_token") {
        const account = [...this.accounts.values()].find((a) => this.refreshTokens.get(a.id) === body.refresh_token);
        if (!account) return this.json(400, { message: "invalid_grant" });
        const next = `TG-refresh-${account.id}-${++this.seq}`; // o antigo deixa de valer
        this.refreshTokens.set(account.id, next);
        return this.json(200, { access_token: account.token, refresh_token: next, expires_in: 15_552_000, user_id: Number(account.id) });
      }
    }

    const account = token ? this.accounts.get(token) : undefined;
    if (!account) return this.json(401, { message: "invalid access token" });

    if (url.pathname === "/users/me") return this.json(200, { id: Number(account.id), nickname: account.nickname, email: account.email, site_id: "MLB" });

    if (url.pathname === "/v1/orders" && method === "POST") {
      const key = headers.get("x-idempotency-key");
      if (!key) return this.json(400, { message: "X-Idempotency-Key obrigatória" });
      const existing = this.byIdempotency.get(`${account.id}:${key}`);
      if (existing) return this.json(201, this.toApi(this.orders.get(existing)!));
      const n = ++this.seq;
      const order: FakeOrder = {
        id: `ORD0${n}TESTE`,
        owner: account.id,
        status: "action_required",
        status_detail: "waiting_transfer",
        total_amount: body.total_amount,
        external_reference: body.external_reference,
        paymentId: `PAY0${n}TESTE`,
        qrCode: `00020101021226860014br.gov.bcb.pix2564qr.mercadopago.test/${n}5204000053039865406${body.total_amount}6304ABCD`,
      };
      this.orders.set(order.id, order);
      this.byIdempotency.set(`${account.id}:${key}`, order.id);
      return this.json(201, this.toApi(order));
    }

    const match = /^\/v1\/orders\/([^/]+)(\/(cancel|refund))?$/.exec(url.pathname);
    if (match) {
      const order = this.orders.get(decodeURIComponent(match[1]!));
      // Cobrança de outra conta: para esta conta ela "não existe".
      if (!order || order.owner !== account.id) return this.json(404, { message: "order not found" });
      if (match[3] === "cancel") {
        if (order.status !== "action_required") return this.json(409, { message: "cannot cancel" });
        order.status = "canceled";
        order.status_detail = "canceled";
      } else if (match[3] === "refund") {
        if (this.refundFails) return this.json(400, { message: "insufficient_amount" });
        if (order.status !== "processed") return this.json(409, { message: "cannot refund" });
        order.status = "refunded";
        order.status_detail = "refunded";
      }
      return this.json(200, this.toApi(order));
    }
    return this.json(404, { message: "not found" });
  }) as typeof fetch;
}
