// Peças reutilizáveis das páginas: situação (pontinho + texto), cabeçalho, painéis, números em faixa,
// tabelas que viram linhas no celular, gráfico em SVG e formulários de ação (sempre com o token contra
// formulários falsos e a chave que impede repetir a ação). Nada de style="": o CSP do painel não deixa.
import { randomToken } from "../../lib/crypto.js";
import { formatDateTime, formatRelative } from "../format.js";
import { html, raw, type SafeHtml } from "../html.js";
import type { Tone } from "../labels.js";
import { type IconName, icon } from "./icons.js";
import { NOTICES_SLOT } from "./layout.js";

type Content = SafeHtml | string | number;

/** Situação: pontinho colorido + texto curto (sem etiqueta com borda). */
export function status(text: string, tone: Tone = "muted"): SafeHtml {
  return html`<span class="status"><span class="dot dot-${tone}" aria-hidden="true"></span>${text}</span>`;
}

/** Cabeçalho da página: data ou contexto pequeno em cima, título e, à direita, o que vale para a página toda. */
export function pageHead(input: { title: string; eyebrow?: Content | null; aside?: SafeHtml | null; back?: { href: string; label: string } | null }): SafeHtml {
  return html`<div class="page-head">
  <div class="page-title">${input.back ? html`<a class="back" href="${input.back.href}">${icon("back")}${input.back.label}</a>` : ""}${
    input.eyebrow ? html`<p class="eyebrow">${input.eyebrow}</p>` : ""
  }<h1>${input.title}</h1></div>
  ${input.aside ? html`<div class="page-aside">${input.aside}</div>` : ""}
</div>${raw(NOTICES_SLOT)}`;
}

/** Painel: só onde agrupa algo de verdade. `flush` = tabela encostada nas bordas. */
export function panel(title: string | null, body: SafeHtml | SafeHtml[], options: { meta?: Content | null; flush?: boolean; tone?: "danger" } = {}): SafeHtml {
  return html`<section class="panel${options.tone ? ` panel-${options.tone}` : ""}">${
    title ? html`<div class="panel-head"><h2 class="panel-title">${title}</h2>${options.meta ? html`<span class="panel-meta">${options.meta}</span>` : ""}</div>` : ""
  }<div class="panel-body${options.flush ? " flush" : ""}">${body}</div></section>`;
}

/** Lista vazia. Com `mascot`, o personagem aparece pequeno (só em estados vazios e erros). */
export function emptyState(text: string, options: { mascot?: "kex" | "kex-dormindo" | "nyx"; action?: SafeHtml } = {}): SafeHtml {
  return html`<div class="empty${options.mascot ? " empty-big" : ""}">${
    options.mascot ? html`<img src="/static/${options.mascot}.png" alt="" width="64" height="64">` : ""
  }<p>${text}</p>${options.action ?? ""}</div>`;
}

/** Os números do topo: uma faixa com divisórias (não uma caixa para cada). */
export function kpis(items: { label: string; value: string; sub?: Content | null }[]): SafeHtml {
  return html`<section class="kpis" aria-label="Resumo">${items.map(
    (k) => html`<div class="kpi"><div class="kpi-label">${k.label}</div><div class="kpi-value num">${k.value}</div>${k.sub ? html`<div class="kpi-sub">${k.sub}</div>` : ""}</div>`,
  )}</section>`;
}

/** Pares rótulo → valor, com linhas finas entre eles. */
export function kv(rows: [label: string, value: Content | null | undefined | false][]): SafeHtml {
  return html`<dl class="kv">${rows
    .filter(([, value]) => value !== null && value !== undefined && value !== false)
    .map(([label, value]) => html`<div><dt>${label}</dt><dd>${value as Content}</dd></div>`)}</dl>`;
}

/** Data recente como "há 2 h" (a data completa no title); antiga, a data. */
export function when(date: Date | null | undefined, now: Date): SafeHtml {
  if (!date) return html`<span class="faint">—</span>`;
  const recent = Math.abs(now.getTime() - date.getTime()) < 7 * 86_400_000;
  return html`<time datetime="${date.toISOString()}" title="${formatDateTime(date)}">${recent ? formatRelative(date, now) : formatDateTime(date).slice(0, 10)}</time>`;
}

/** Seletor segmentado (período, abertos/fechados...). */
export function segmented(label: string, items: { href: string; label: string; active: boolean }[]): SafeHtml {
  return html`<nav class="seg" aria-label="${label}">${items.map(
    (i) => html`<a href="${i.href}"${i.active ? raw(' class="on" aria-current="page"') : ""}>${i.label}</a>`,
  )}</nav>`;
}

/** Barrinha de participação (0 a 1), em passos de 5% por classe (nada de style=""). */
export function share(fraction: number): SafeHtml {
  const step = Math.max(0, Math.min(100, Math.round((fraction * 100) / 5) * 5));
  return html`<span class="share" aria-hidden="true"><i class="w-${String(step)}"></i></span>`;
}

interface Column {
  label: string;
  /** Número: alinhado à direita, algarismos tabulares. */
  num?: boolean;
  /**
   * No celular a linha vira um bloco: main (em cima à esquerda), end (em cima à direita), sub (embaixo à
   * esquerda), end2 (embaixo à direita), full (uma linha a mais, inteira: botões). Sem papel, a coluna some
   * no celular.
   */
  role?: "main" | "sub" | "end" | "end2" | "full";
}

/**
 * Tabela. Com papéis nas colunas, no celular cada linha vira um bloco de duas linhas (sem rolagem lateral).
 * Sem papéis, cada célula vira "rótulo: valor" embaixo da primeira.
 */
export function dataTable(columns: Column[], rows: Content[][]): SafeHtml {
  const stacked = columns.some((c) => c.role);
  return html`<div class="table-wrap"><table class="t ${stacked ? "t-rows" : "t-cards"}">
<thead><tr>${columns.map((c) => html`<th class="${c.num ? "r" : ""}">${c.label}</th>`)}</tr></thead>
<tbody>${rows.map(
    (row) =>
      html`<tr>${row.map((cell, i) => {
        const column = columns[i]!;
        const classes = [column.num ? "r" : "", column.role ? `c-${column.role}` : stacked ? "c-hide" : ""].filter(Boolean).join(" ");
        return html`<td${classes ? html` class="${classes}"` : ""}${stacked ? "" : html` data-label="${column.label}"`}>${cell}</td>`;
      })}</tr>`,
  )}</tbody>
</table></div>`;
}

/** Teto "redondo" do eixo (ex.: 342 → 400; 1.730 → 2.000). */
function niceMax(value: number): number {
  if (value <= 0) return 1;
  const power = 10 ** Math.floor(Math.log10(value));
  for (const step of [1, 2, 2.5, 4, 5, 10]) if (step * power >= value) return step * power;
  return 10 * power;
}

/**
 * Gráfico de barras: as barras são atributos do SVG (que estica para caber, sem distorcer as linhas), os
 * rótulos dos eixos ficam em HTML (tamanho fixo em qualquer tela). A barra mais recente fica em destaque.
 */
export function barChart(input: {
  label: string;
  points: { label: string; value: number; title: string }[];
  format: (value: number) => string;
  lastLabel?: string;
}): SafeHtml {
  const points = input.points;
  if (points.length === 0) return emptyState("Sem dados no período.");
  const top = niceMax(Math.max(...points.map((p) => p.value)));
  const slot = 10;
  const width = points.length * slot;
  const bars = points.map((p, i) => {
    const h = p.value > 0 ? Math.max(1.5, (p.value / top) * 100) : 1;
    const last = i === points.length - 1;
    const cls = p.value > 0 ? (last ? "last" : "") : "zero";
    return html`<rect x="${(i * slot + 1.6).toFixed(1)}" y="${(100 - h).toFixed(2)}" width="${(slot - 3.2).toFixed(1)}" height="${h.toFixed(2)}"${cls ? html` class="${cls}"` : ""}><title>${p.title}</title></rect>`;
  });
  // Até 5 datas, espalhadas, sempre com a primeira e a última.
  const count = Math.min(5, points.length);
  const ticks = [...new Set(Array.from({ length: count }, (_, i) => (count === 1 ? 0 : Math.round((i * (points.length - 1)) / (count - 1)))))];
  return html`<div class="chart" role="img" aria-label="${input.label}">
  <div class="chart-y num" aria-hidden="true"><span>${input.format(top)}</span><span>${input.format(top / 2)}</span><span>${input.format(0)}</span></div>
  <div class="chart-plot"><svg viewBox="0 0 ${width} 100" preserveAspectRatio="none" aria-hidden="true" focusable="false">
    <g class="grid"><line x1="0" x2="${width}" y1="0.5" y2="0.5" vector-effect="non-scaling-stroke"></line><line x1="0" x2="${width}" y1="50" y2="50" vector-effect="non-scaling-stroke"></line><line x1="0" x2="${width}" y1="99.5" y2="99.5" vector-effect="non-scaling-stroke"></line></g>
    ${bars}
  </svg></div>
  <div class="chart-x num" aria-hidden="true">${ticks.map((i) => html`<span>${i === points.length - 1 && input.lastLabel ? input.lastLabel : points[i]!.label}</span>`)}</div>
</div>`;
}

export function hiddenCsrf(csrf: string): SafeHtml {
  return html`<input type="hidden" name="_csrf" value="${csrf}">`;
}

const BUTTON: Record<"primary" | "danger" | "default", string> = { primary: "btn btn-primary", danger: "btn btn-danger", default: "btn" };

/**
 * Botão de ação da loja: grava um comando na fila (o bot executa). A chave única impede que um clique
 * duplo ou um F5 repita a ação. `confirm` pede confirmação antes (com o JS ligado). Ação perigosa (danger)
 * é texto vermelho, nunca o botão principal.
 */
export function actionForm(input: {
  storeId: string;
  csrf: string;
  type: string;
  fields?: Record<string, string>;
  label: string;
  tone?: "primary" | "danger" | "default";
  confirm?: string;
  disabled?: boolean;
  extra?: SafeHtml;
  /** Página para voltar depois que o bot terminar (ex.: o próprio pedido). */
  back?: string;
  icon?: IconName;
}): SafeHtml {
  return html`<form method="post" action="/loja/${input.storeId}/acao" class="action"${input.confirm ? html` data-confirm="${input.confirm}"` : ""}>
${hiddenCsrf(input.csrf)}<input type="hidden" name="tipo" value="${input.type}"><input type="hidden" name="chave" value="${randomToken(16)}">${
    input.back ? html`<input type="hidden" name="voltar" value="${input.back}">` : ""
  }
${Object.entries(input.fields ?? {}).map(([k, v]) => html`<input type="hidden" name="${k}" value="${v}">`)}
${input.extra ?? ""}
<button type="submit" class="${BUTTON[input.tone ?? "default"]}"${input.disabled ? raw(" disabled") : ""}>${input.icon ? icon(input.icon) : ""}${input.label}</button>
</form>`;
}

/** Paginação simples por "anteriores"/"próximos" com os filtros da URL. */
export function pager(base: string, params: URLSearchParams, page: number, hasNext: boolean): SafeHtml {
  if (page <= 1 && !hasNext) return raw("");
  const link = (p: number) => {
    const next = new URLSearchParams(params);
    if (p <= 1) next.delete("pagina");
    else next.set("pagina", String(p));
    const query = next.toString();
    return `${base}${query ? `?${query}` : ""}`;
  };
  return html`<nav class="pager" aria-label="Páginas">${page > 1 ? html`<a class="btn" href="${link(page - 1)}">${icon("back")}Anteriores</a>` : html`<span></span>`}<span class="faint">Página ${page}</span>${
    hasNext ? html`<a class="btn" href="${link(page + 1)}">Próximos${icon("chev")}</a>` : html`<span></span>`
  }</nav>`;
}

/** Barra de filtros (formulário GET). */
export function filters(action: string, fields: SafeHtml, clearHref?: string): SafeHtml {
  return html`<form class="filters" method="get" action="${action}">${fields}<div class="filters-go"><button class="btn" type="submit">${icon("search")}Filtrar</button>${
    clearHref ? html`<a class="link-muted" href="${clearHref}">Limpar</a>` : ""
  }</div></form>`;
}
