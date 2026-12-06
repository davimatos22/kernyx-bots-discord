// Páginas simples do painel: entrar, mensagens (erros e avisos) e a escolha da loja.
import { html } from "../html.js";
import { initials } from "../labels.js";
import { status } from "./components.js";
import { discordLogo, icon } from "./icons.js";
import { layout, type LayoutInput } from "./layout.js";

/** Erro ou aviso. O mascote aparece pequeno (só aqui e em listas vazias). */
export function messagePage(input: { title: string; text: string; kind: "info" | "error"; user?: LayoutInput["user"]; back?: string | null }): string {
  return layout({
    title: input.title,
    bare: true,
    body: html`<section class="message">
  <a class="wordmark" href="/lojas">kernyx<span>.</span></a>
  <div><img src="/static/${input.kind === "error" ? "kex-pensando" : "kex-dormindo"}.png" alt="" width="64" height="64"></div>
  <h1>${input.title}</h1>
  <p>${input.text}</p>
  ${input.back ? html`<a class="btn" href="${input.back}">${icon("back")}Voltar</a>` : html`<a class="btn" href="/lojas">${icon("back")}Voltar às minhas lojas</a>`}
</section>`,
  });
}

export function loginPage(input: { enabled: boolean; error?: string | null; returnTo?: string | null }): string {
  const href = input.returnTo ? `/entrar?voltar=${encodeURIComponent(input.returnTo)}` : "/entrar";
  return layout({
    title: "Entrar",
    bare: true,
    body: html`<section class="login">
  <div class="wordmark">kernyx<span>.</span></div>
  <h1>Painel da sua loja</h1>
  <p>Vendas, pedidos e configurações da loja no navegador. Entre com a mesma conta do Discord que você usa no servidor.</p>
  ${input.error ? html`<div class="banner banner-danger" role="alert">${icon("alert")}<span>${input.error}</span></div>` : ""}
  ${
    input.enabled
      ? html`<a class="btn btn-discord" href="${href}">${discordLogo()}Entrar com o Discord</a>
  <p class="fine">${icon("lock")}<span>O painel só recebe seu nome e sua foto do Discord. Nunca pedimos sua senha.</span></p>`
      : html`<div class="banner banner-warning">${icon("alert")}<span>O login ainda não foi configurado neste computador. Fale com quem cuida do Kernyx.</span></div>`
  }
</section>`,
  });
}

export interface StoreChoice {
  id: string;
  name: string;
  modules: string[];
  /** "indisponivel" = o Discord não respondeu; "sem-bot" = o bot da loja não está no servidor dela. */
  level: "admin" | "staff" | null | "indisponivel" | "sem-bot";
}

const MODULES: Record<string, string> = { loja: "Kex (loja)", seguranca: "Nyx (segurança)" };

export function storesPage(input: { user: NonNullable<LayoutInput["user"]>; stores: StoreChoice[]; operator: boolean }): string {
  // Só as lojas confirmadas aparecem pelo nome: uma loja que não deu para conferir pode nem ser da pessoa.
  const visible = input.stores.filter((s) => s.level === "admin" || s.level === "staff");
  const unknown = input.stores.filter((s) => s.level === "indisponivel").length;
  const noBot = input.stores.filter((s) => s.level === "sem-bot").length;
  const unchecked =
    unknown || noBot
      ? html`<div class="banner banner-warning" role="status">${icon("alert")}<span>${[
          unknown ? `${unknown === 1 ? "Uma loja não pôde ser conferida" : `${unknown} lojas não puderam ser conferidas`}: o Discord não respondeu agora. Recarregue em instantes.` : "",
          noBot ? `${noBot === 1 ? "Uma loja não pôde ser conferida" : `${noBot} lojas não puderam ser conferidas`}: o bot não está no servidor da loja. Se a loja é sua, adicione o bot de novo ao servidor.` : "",
        ]
          .filter(Boolean)
          .join(" ")}</span></div>`
      : "";
  return layout({
    title: "Minhas lojas",
    user: input.user,
    body: html`<div class="page-head"><div class="page-title"><h1>Minhas lojas</h1></div></div>
${unchecked}
${
  visible.length === 0 && !input.operator && !unknown && !noBot
    ? html`<div class="empty empty-big"><img src="/static/kex-dormindo.png" alt="" width="64" height="64"><p>Você não é da equipe de nenhuma loja do Kernyx. Peça ao dono da loja o cargo de administrador ou de suporte no servidor dela.</p>
  <form method="post" action="/sair"><input type="hidden" name="_csrf" value="${input.user.csrf}"><button class="btn" type="submit">Entrar com outra conta</button></form></div>`
    : html`<ul class="list-rows">${visible.map(
        (s) => html`<li>${html`<a href="/loja/${s.id}"><span class="store-mark" aria-hidden="true">${initials(s.name)}</span><span class="grow"><span class="title">${s.name}</span><span class="sub">${
                s.level === "admin" ? "Administrador" : "Equipe"
              } · ${s.modules.map((m) => MODULES[m] ?? m).join(" · ")}</span></span>${icon("chev", "chev")}</a>`}</li>`,
      )}${
        input.operator
          ? html`<li><a href="/central"><span class="store-mark" aria-hidden="true">${icon("pulse")}</span><span class="grow"><span class="title">Central do Kernyx</span><span class="sub">Lojas dos clientes, ativações e saúde</span></span>${icon("chev", "chev")}</a></li>`
          : ""
      }</ul>`
}
<h2 class="section-title">Sua conta</h2>
<div class="actions"><span class="status">${status(`Conectado como ${input.user.username}`, "ok")}</span>
<form method="post" action="/sair/todos"><input type="hidden" name="_csrf" value="${input.user.csrf}"><button class="btn btn-danger" type="submit">Sair de todos os aparelhos</button></form></div>`,
  });
}
