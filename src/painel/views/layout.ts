// Moldura das páginas do painel. No computador: barra lateral fixa (marca, loja, menu agrupado com as
// pendências, plano e conta). No celular: barra de cima com a marca, a loja e um botão de menu que abre o
// mesmo menu (um <details>: funciona sem JavaScript e pelo teclado). Nada externo além das imagens do
// Discord (avatares e fotos de produto).
import { html, raw, type SafeHtml } from "../html.js";
import { initials, plural } from "../labels.js";
import { assetHref } from "../static.js";
import type { StoreNotice } from "../store-status.js";
import { type IconName, icon, iconSprite } from "./icons.js";

export interface NavItem {
  key: string;
  label: string;
  href: string;
  icon?: IconName;
  /** Pendências ao lado do item (só aparece com 1 ou mais). */
  count?: number;
  /** Grupo do menu (sem grupo = o bloco de cima, sem título). */
  group?: string;
}

export interface LayoutInput {
  title: string;
  body: SafeHtml;
  user?: { username: string; avatarUrl: string | null; csrf: string } | null;
  store?: { id: string; name: string; levelLabel: string } | null;
  nav?: NavItem[];
  active?: string;
  notices?: StoreNotice[];
  /** Linha do plano no pé do menu (ex.: "Plano Kex em dia até 20/11"). */
  plan?: string | null;
  /** Página sem menu (entrar, erros sem sessão). */
  bare?: boolean;
}

function avatar(user: NonNullable<LayoutInput["user"]>): SafeHtml {
  return user.avatarUrl
    ? html`<img class="avatar" src="${user.avatarUrl}" alt="" width="26" height="26">`
    : html`<span class="avatar" aria-hidden="true">${initials(user.username).slice(0, 1)}</span>`;
}

function navList(items: NavItem[], active: string | undefined): SafeHtml {
  const groups: { name: string | undefined; items: NavItem[] }[] = [];
  for (const item of items) {
    const last = groups[groups.length - 1];
    if (last && last.name === item.group) last.items.push(item);
    else groups.push({ name: item.group, items: [item] });
  }
  return html`${groups.map(
    (g) => html`<div class="nav-group">${g.name ? html`<div class="nav-label">${g.name}</div>` : ""}${g.items.map((item) => {
      const on = item.key === active;
      return html`<a href="${item.href}"${on ? raw(' class="on" aria-current="page"') : ""}>${item.icon ? icon(item.icon) : ""}<span>${item.label}</span>${
        item.count ? html`<span class="count num" aria-label="${plural(item.count, "pendente", "pendentes")}">${item.count}</span>` : ""
      }</a>`;
    })}</div>`,
  )}`;
}

function storeSwitch(store: NonNullable<LayoutInput["store"]>): SafeHtml {
  return html`<a class="store" href="/lojas" title="Trocar de loja"><span class="store-mark" aria-hidden="true">${initials(store.name)}</span><span class="store-text"><span class="store-name">${store.name}</span><span class="store-role">${store.levelLabel}</span></span>${icon("updown")}</a>`;
}

function account(user: NonNullable<LayoutInput["user"]>): SafeHtml {
  return html`<div class="me">${avatar(user)}<span class="me-name">${user.username}</span><form method="post" action="/sair"><input type="hidden" name="_csrf" value="${user.csrf}"><button class="link-muted" type="submit">Sair</button></form></div>`;
}

/** Marca que o cabeçalho da página deixa logo depois dele: os avisos da loja entram ali (abaixo do título). */
export const NOTICES_SLOT = "<!--avisos-->";

/** Põe os avisos no lugar marcado pelo cabeçalho; sem cabeçalho, no começo da página. */
function withNotices(body: SafeHtml, list: StoreNotice[]): SafeHtml {
  const rendered = notices(list).value;
  const at = body.value.indexOf(NOTICES_SLOT);
  if (at < 0) return raw(rendered + body.value);
  return raw(body.value.slice(0, at) + rendered + body.value.slice(at + NOTICES_SLOT.length));
}

function notices(list: StoreNotice[]): SafeHtml {
  return html`${list.map(
    (n) =>
      html`<div class="banner banner-${n.kind}" role="${n.kind === "info" ? "status" : "alert"}">${icon(n.kind === "info" ? "info" : "alert")}<span>${n.text}</span>${
        n.action ? html`<a href="${n.action.href}" target="_blank" rel="noopener noreferrer">${n.action.label}</a>` : ""
      }</div>`,
  )}`;
}

export function layout(input: LayoutInput): string {
  const nav = input.nav ?? [];
  const head = html`<!doctype html>
<html lang="pt-BR">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex">
<meta name="color-scheme" content="dark">
<title>${input.title} · Kernyx</title>
<link rel="icon" href="/static/icone.svg" type="image/svg+xml">
<link rel="stylesheet" href="${assetHref("/static/app.css")}">
<script src="${assetHref("/static/app.js")}" defer></script>
</head>`;
  if (input.bare || !input.user) {
    return html`${head}
<body class="bare">${iconSprite()}
<main class="bare-main" id="conteudo">${withNotices(input.body, [])}</main>
</body>
</html>`.value;
  }
  const user = input.user;
  const menu = html`${input.store ? storeSwitch(input.store) : ""}${nav.length ? html`<nav class="nav" aria-label="Menu">${navList(nav, input.active)}</nav>` : ""}`;
  const foot = html`<div class="side-foot">${input.plan ? html`<p class="plan">${input.plan}</p>` : ""}${account(user)}</div>`;
  return html`${head}
<body>${iconSprite()}
<a class="skip" href="#conteudo">Pular para o conteúdo</a>
<div class="app${nav.length ? "" : " app-simple"}">
  <aside class="side" aria-label="Menu do painel">
    <a class="wordmark" href="/lojas">kernyx<span>.</span></a>
    ${menu}
    ${foot}
  </aside>
  <div class="main">
    <header class="topbar">
      <a class="wordmark" href="/lojas">kernyx<span>.</span></a>
      ${input.store ? html`<span class="topbar-store">${input.store.name}</span>` : ""}
      <details class="menu">
        <summary aria-label="Abrir o menu">${icon("menu", "menu-open")}${icon("close", "menu-close")}</summary>
        <div class="menu-panel">${menu}${foot}</div>
      </details>
    </header>
    <main class="wrap" id="conteudo">
${withNotices(input.body, input.notices ?? [])}
    </main>
  </div>
</div>
</body>
</html>`.value;
}
