// Login do painel com o Discord (OAuth2, escopo "identify"): "state" aleatório de uso único guardado como
// hash (10 minutos) e PKCE S256 com o verificador cifrado — o mesmo cuidado do login do Mercado Pago.
// O Client Secret só é usado aqui, no servidor.
import { prisma } from "../../database/client.js";
import { decryptSecret, encryptSecret, randomToken, sha256 } from "../../lib/crypto.js";
import type { DiscordIdentity } from "./session.js";

const STATE_TTL_MS = 10 * 60_000;
const DISCORD_API = "https://discord.com/api/v10";

export interface DiscordOAuth {
  /** Endereço do Discord para onde a pessoa vai autorizar. */
  authorizeUrl(input: { state: string; codeChallenge: string }): string;
  /** Troca o código pela identidade de quem autorizou (falha → erro). */
  exchange(input: { code: string; codeVerifier: string }): Promise<DiscordIdentity>;
}

type FetchLike = (url: string, init?: RequestInit) => Promise<Response>;

export function discordOAuth(config: { clientId: string; clientSecret: string; redirectUri: string }, fetchImpl: FetchLike = fetch): DiscordOAuth {
  return {
    authorizeUrl({ state, codeChallenge }) {
      const params = new URLSearchParams({
        client_id: config.clientId,
        response_type: "code",
        redirect_uri: config.redirectUri,
        scope: "identify",
        state,
        code_challenge: codeChallenge,
        code_challenge_method: "S256",
        // Sem prompt=none: quem nunca entrou precisa ver a tela de autorizar do Discord (com "none" a pessoa
        // pode voltar com erro em vez de autorizar).
      });
      return `https://discord.com/oauth2/authorize?${params.toString()}`;
    },
    async exchange({ code, codeVerifier }) {
      const tokenResponse = await fetchImpl(`${DISCORD_API}/oauth2/token`, {
        method: "POST",
        headers: { "content-type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({
          client_id: config.clientId,
          client_secret: config.clientSecret,
          grant_type: "authorization_code",
          code,
          redirect_uri: config.redirectUri,
          code_verifier: codeVerifier,
        }).toString(),
        signal: AbortSignal.timeout(10_000),
      });
      if (!tokenResponse.ok) throw new Error(`O Discord recusou o código (${tokenResponse.status}).`);
      const token = (await tokenResponse.json()) as { access_token?: string; token_type?: string };
      if (!token.access_token) throw new Error("O Discord não devolveu o acesso.");
      const me = await fetchImpl(`${DISCORD_API}/users/@me`, {
        headers: { authorization: `Bearer ${token.access_token}` },
        signal: AbortSignal.timeout(10_000),
      });
      if (!me.ok) throw new Error(`O Discord não mostrou a conta (${me.status}).`);
      const user = (await me.json()) as { id?: string; username?: string; global_name?: string | null; avatar?: string | null };
      if (!user.id || !/^\d{17,20}$/.test(user.id)) throw new Error("Conta do Discord inválida.");
      return { id: user.id, username: user.global_name || user.username || user.id, avatar: user.avatar ?? null };
    },
  };
}

/** PKCE S256: o desafio é o SHA-256 (base64url) do verificador. */
export function pkceChallenge(verifier: string): string {
  return sha256(verifier);
}

/** Começa um login: guarda o "state" (só o hash) e o verificador PKCE cifrado. */
export async function startLogin(returnTo: string | null, now = new Date()): Promise<{ state: string; codeVerifier: string }> {
  const state = randomToken(32);
  const codeVerifier = randomToken(48);
  await prisma.dashboardLoginState.create({
    data: {
      stateHash: sha256(state),
      codeVerifierEnc: encryptSecret(codeVerifier),
      returnTo: safeReturnTo(returnTo),
      expiresAt: new Date(now.getTime() + STATE_TTL_MS),
    },
  });
  await prisma.dashboardLoginState.deleteMany({ where: { expiresAt: { lt: new Date(now.getTime() - 86_400_000) } } }).catch(() => undefined);
  return { state, codeVerifier };
}

/** Uso único: só a primeira volta com este state, dentro do prazo, segue. */
export async function finishLogin(state: string, now = new Date()): Promise<{ codeVerifier: string; returnTo: string | null } | null> {
  if (state.length > 100) return null;
  const stateHash = sha256(state);
  const claimed = await prisma.dashboardLoginState.updateMany({ where: { stateHash, usedAt: null, expiresAt: { gt: now } }, data: { usedAt: now } });
  if (claimed.count !== 1) return null;
  const row = await prisma.dashboardLoginState.findUnique({ where: { stateHash } });
  if (!row) return null;
  return { codeVerifier: decryptSecret(row.codeVerifierEnc), returnTo: row.returnTo };
}

/** Só caminhos do próprio painel (nada de "//outro-site" nem "https://..."). */
export function safeReturnTo(value: string | null | undefined): string | null {
  if (!value?.startsWith("/") || value.startsWith("//") || value.includes("\\") || value.length > 300) return null;
  return value;
}
