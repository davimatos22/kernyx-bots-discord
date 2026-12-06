// O que cada rota do painel recebe: requisição, sessão, dependências trocáveis (testes) e respostas.
import type { IncomingMessage, ServerResponse } from "node:http";
import type { StaffLevel } from "../modules/staff/staff-access.js";
import type { AccessResolver } from "./access.js";
import type { DiscordOAuth } from "./auth/oauth.js";
import type { GuildDirectory } from "./guild-directory.js";
import type { PainelSession } from "./auth/session.js";
import type { StoreStatus } from "./store-status.js";
import type { PainelStore } from "./stores.js";

export interface PainelDeps {
  /** Endereço público, se os cookies exigem HTTPS e quem opera o Kernyx. */
  config: { url: string; secure: boolean; operators: string[] };
  /** null = login desligado (falta DISCORD_CLIENT_SECRET, PAINEL_URL ou SECRET_KEY). */
  oauth: DiscordOAuth | null;
  access: AccessResolver;
  /** Canais e cargos de cada loja, para os campos de escolha (sem ele, os formulários avisam que não deu para ler). */
  directory?: GuildDirectory;
  /** Painel rodando na central (TENANT_ID=kernyx): só aí existe a visão do operador. */
  central: boolean;
  now?: () => Date;
}

export interface PainelContext {
  req: IncomingMessage;
  res: ServerResponse;
  url: URL;
  ip: string;
  now: Date;
  deps: PainelDeps;
  session: PainelSession | null;
  csrf: string | null;
  /** Corpo do formulário (POST), já lido e limitado. */
  form: URLSearchParams | null;
}

export interface LoggedContext extends PainelContext {
  session: PainelSession;
  csrf: string;
}

export interface StoreContext extends LoggedContext {
  store: PainelStore;
  level: StaffLevel;
  status: StoreStatus;
}

/** Erro mostrado como página (status + texto simples). */
export class PainelError extends Error {
  constructor(
    readonly status: number,
    readonly title: string,
    readonly text: string,
    /** Página para o botão "Voltar" do aviso (a tela de onde a ação saiu). Sem ela, volta às lojas. */
    public back: string | null = null,
  ) {
    super(title);
  }
}

export const notFound = () => new PainelError(404, "Não encontrado", "Esta página não existe ou você não tem acesso a ela.");
export const forbidden = (text = "Isso é só para a equipe da loja.") => new PainelError(403, "Sem permissão", text);
