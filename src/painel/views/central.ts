// Central do Kernyx no painel (só operadores, só no painel da central): as lojas dos clientes, a ficha de
// cada uma (sinais de uso indevido, nunca prova), suspender/reativar, ativações dos planos e a saúde dos
// bots. Suspender, reativar e mexer nas ativações viram comandos para o bot da central.
import { ACTIVATION_STAGES, type ActivationWithOrder, isActivationLate, MAX_ACTIVATION_NOTE } from "../../modules/activations/activation.service.js";
import type { TenantLicense } from "../../modules/licenses/license-sync.service.js";
import type { StoreReport, StoreSignal } from "../../modules/tenants/store-report.js";
import type { TenantPayments } from "../../modules/tenants/tenant-overview.js";
import type { Tenant } from "../../modules/tenants/tenant-registry.js";
import type { TenantSuspension } from "../../modules/tenants/tenant-suspension.js";
import { formatBRL, formatDate, formatDateTime, formatRelative } from "../format.js";
import { html, raw, type SafeHtml } from "../html.js";
import { ACTIVATION_STAGE, plural, signalText } from "../labels.js";
import type { Viewer } from "./actions.js";
import { dataTable, emptyState, kpis, kv, pageHead, panel, status, when } from "./components.js";
import { editForm, formPanel, formSection, selectField, textArea } from "./editors.js";
import { icon } from "./icons.js";
import type { NavItem } from "./layout.js";

export const CENTRAL_NAV: NavItem[] = [
  { key: "lojas", label: "Lojas", href: "/central", icon: "store", group: "Central do Kernyx" },
  { key: "ativacoes", label: "Ativações", href: "/central/ativacoes", icon: "rocket", group: "Central do Kernyx" },
  { key: "saude", label: "Saúde", href: "/central/saude", icon: "pulse", group: "Central do Kernyx" },
  { key: "loja", label: "Loja oficial", href: "/loja/kernyx", icon: "home", group: "Atalhos" },
];

export interface BotBeat {
  product: "kex" | "nyx";
  online: boolean;
  lastAt: Date;
}

interface StoreRow {
  tenant: Tenant;
  license: TenantLicense;
  payments: TenantPayments | null;
  bots: BotBeat[];
  signals: number | null;
}

/** "até 10/11/2026", "sem prazo", "venceu em ...", "sem plano". */
function licenseText(value: Date | null | undefined, now: Date): SafeHtml {
  if (value === undefined) return status("sem plano", "off");
  if (value === null) return status("sem prazo", "ok");
  return value > now ? status(`até ${formatDate(value).slice(0, 5)}`, "ok") : status(`venceu ${formatDate(value).slice(0, 5)}`, "bad");
}

function botsText(bots: BotBeat[], modules: string[]): SafeHtml {
  const wanted = [modules.includes("loja") ? "kex" : null, modules.includes("seguranca") ? "nyx" : null].filter(Boolean) as ("kex" | "nyx")[];
  return html`<span class="bots">${wanted.map((product) => {
    const beat = bots.find((b) => b.product === product);
    const name = product === "kex" ? "Kex" : "Nyx";
    return beat?.online ? status(`${name} ligado`, "ok") : status(beat ? `${name} parado` : `${name} sem sinal`, "bad");
  })}</span>`;
}

export function centralStoresBody(input: { rows: StoreRow[]; suspensions: Map<string, TenantSuspension>; now: Date }): SafeHtml {
  const active = input.rows.filter((r) => r.tenant.active);
  const stopped = active.filter((r) => r.bots.some((b) => !b.online) || r.bots.length === 0).length;
  const risky = input.rows.filter((r) => (r.signals ?? 0) > 0).length;
  return html`${pageHead({ eyebrow: "Central do Kernyx", title: "Lojas dos clientes" })}
${kpis([
  { label: "Lojas ativas", value: String(active.length), sub: plural(input.rows.length - active.length, "pausada", "pausadas") },
  { label: "Suspensas", value: String(input.suspensions.size) },
  { label: "Com bot parado", value: String(stopped) },
  { label: "Com sinais de risco", value: String(risky) },
])}
${panel(
  null,
  input.rows.length
    ? dataTable(
        [
          { label: "Loja", role: "main" },
          { label: "Kex", role: "sub" },
          { label: "Nyx" },
          { label: "Bots", role: "end2" },
          { label: "Recebe por" },
          { label: "Situação", role: "end" },
        ],
        input.rows.map((r) => [
          html`<a class="cell-name" href="/central/loja/${r.tenant.id}">${r.tenant.name}</a> <span class="faint mono small">${r.tenant.id}</span>`,
          r.tenant.modules.includes("loja") ? licenseText(r.license.kex, input.now) : html`<span class="faint">—</span>`,
          r.tenant.modules.includes("seguranca") ? licenseText(r.license.nyx, input.now) : html`<span class="faint">—</span>`,
          r.tenant.active ? botsText(r.bots, r.tenant.modules) : status("pausada", "off"),
          r.payments ? (r.payments.mode === "mercado_pago" ? "Mercado Pago" : "PIX manual") : html`<span class="faint">—</span>`,
          html`${
            input.suspensions.has(r.tenant.id)
              ? status("Suspensa", "bad")
              : r.signals
                ? status(plural(r.signals, "sinal", "sinais"), "warn")
                : r.tenant.trialUntil && r.tenant.trialUntil > input.now
                  ? status(`teste até ${formatDate(r.tenant.trialUntil).slice(0, 5)}`, "info")
                  : status("Normal", "ok")
          }`,
        ]),
      )
    : emptyState("Nenhum cliente cadastrado ainda (npm run cliente -- novo).", { mascot: "kex-dormindo" }),
  { flush: true },
)}`;
}

export function centralStoreBody(input: {
  viewer: Viewer;
  tenant: Tenant;
  report: StoreReport | null;
  signals: StoreSignal[];
  suspension: TenantSuspension | null;
  license: TenantLicense;
  bots: BotBeat[];
  now: Date;
}): SafeHtml {
  const { tenant: t, report: r, viewer } = input;
  const back = `/central/loja/${t.id}`;
  const suspend = input.suspension
    ? formSection(
        "Loja suspensa",
        `Desde ${formatRelative(input.suspension.at, input.now)}. Motivo: ${input.suspension.reason}`,
        editForm({
          viewer,
          back,
          type: "tenant.reinstate",
          fields: { tenantId: t.id },
          tone: "primary",
          submit: "Reativar a loja",
          confirm: `Reativar ${t.name}? Ela volta a aceitar pedidos em até um minuto e o dono é avisado.`,
          body: raw(""),
        }),
      )
    : formSection(
        "Suspender a loja",
        "Por uso indevido, sempre com motivo. A loja para de aceitar pedidos novos (quem já pagou recebe) e o dono é avisado.",
        editForm({
          viewer,
          back,
          type: "tenant.suspend",
          fields: { tenantId: t.id },
          tone: "danger",
          submit: "Suspender",
          confirm: `Suspender ${t.name}? O dono é avisado com o motivo.`,
          body: textArea("reason", "Motivo (o dono e a equipe da loja leem; sem dados pessoais de terceiros)", null, { max: 300, rows: 3 }),
        }),
      );
  return html`${pageHead({
    back: { href: "/central", label: "Lojas" },
    title: t.name,
    aside: html`<div class="bots">${input.suspension ? status("Suspensa", "bad") : status("Normal", "ok")}${t.active ? botsText(input.bots, t.modules) : status("pausada", "off")}</div>`,
  })}
${
  r
    ? kpis([
        { label: "Vendas em 30 dias", value: formatBRL(r.sales30d.totalCents), sub: plural(r.sales30d.count, "pedido", "pedidos") },
        { label: "Produtos à venda", value: String(r.activeProducts) },
        { label: "Tickets abertos", value: String(r.openTickets) },
        { label: "Nota", value: r.rating.average === null ? "—" : r.rating.average.toFixed(1).replace(".", ","), sub: plural(r.rating.count, "avaliação", "avaliações") },
      ])
    : t.modules.includes("loja")
      ? html`<div class="banner banner-warning">${icon("alert")}<span>Não consegui ler o banco desta loja agora.</span></div>`
      : ""
}
<div class="cols">
${panel(
  "Sinais para conferir",
  input.signals.length
    ? html`<p class="note">Sinais não são prova: abra a loja, converse com o dono e só suspenda com motivo claro.</p><ul class="rows signals">${input.signals.map(
        (s) => html`<li>${status(signalText(s), "warn")}</li>`,
      )}</ul>`
    : html`<p class="note">Nenhum sinal agora.</p>`,
)}
${panel(
  "Cliente",
  kv([
    ["Loja", html`<span class="mono">${t.id}</span>`],
    ["Dono", t.ownerDiscordId ? html`<span class="mono">${t.ownerDiscordId}</span>` : html`<span class="faint">—</span>`],
    ["Kex", t.modules.includes("loja") ? licenseText(input.license.kex, input.now) : html`<span class="faint">não contratado</span>`],
    ["Nyx", t.modules.includes("seguranca") ? licenseText(input.license.nyx, input.now) : html`<span class="faint">não contratado</span>`],
    ["Último pedido", r ? (r.lastOrderAt ? when(r.lastOrderAt, input.now) : html`<span class="faint">nenhum</span>`) : null],
  ]),
)}
</div>
${
  r?.products.length
    ? panel(
        "Produtos à venda",
        dataTable(
          [{ label: "Produto", role: "main" }, { label: "Preço", num: true, role: "end" }, { label: "Palavras suspeitas", role: "sub" }],
          r.products.map((p) => [html`<span class="cell-name">${p.name}</span>`, formatBRL(p.priceCents), p.flagged.length ? status(p.flagged.join(", "), "warn") : html`<span class="faint m-hide">—</span>`]),
        ),
        { flush: true },
      )
    : ""
}
${formPanel("Suspensão", [suspend])}`;
}

export function activationsBody(input: { viewer: Viewer; activations: ActivationWithOrder[]; now: Date }): SafeHtml {
  const late = input.activations.filter((a) => isActivationLate(a, input.now)).length;
  const stageOptions = ACTIVATION_STAGES.map((s): [string, string] => [s, ACTIVATION_STAGE[s]?.text ?? s]);
  return html`${pageHead({ eyebrow: "Central do Kernyx", title: "Ativações dos planos" })}
<p class="note spaced-bottom">Prazo de até 72 horas corridas desde a confirmação do pagamento. Nada é marcado como ativado sozinho.</p>
${kpis([
  { label: "Em aberto", value: String(input.activations.length) },
  { label: "Atrasadas", value: String(late) },
])}
${
  input.activations.length
    ? input.activations.map((a) => {
        const back = "/central/ativacoes";
        const item = a.order.items.map((i) => `${i.quantity}× ${i.productName}`).join(", ");
        const lateNow = isActivationLate(a, input.now);
        const stage = ACTIVATION_STAGE[a.status] ?? { text: a.status, tone: "muted" as const };
        return formPanel(`${a.order.code} · ${a.order.user.username}`, [
          formSection(
            item,
            null,
            kv([
              ["Situação", lateNow ? status("Atrasada", "bad") : status(stage.text, stage.tone)],
              ["Prazo", html`${formatDateTime(a.dueAt)} <span class="faint">(${formatRelative(a.dueAt, input.now)})</span>`],
              ["Servidor do cliente", a.guildId ? html`<span class="mono">${a.guildId}</span>` : html`<span class="faint">ainda não informado</span>`],
            ]),
          ),
          formSection(
            "Etapa",
            "O cliente é avisado no privado quando a etapa muda.",
            editForm({
              viewer: input.viewer,
              back,
              type: "activation.stage",
              fields: { orderId: a.order.id },
              submit: "Mudar etapa",
              body: selectField("stage", "Etapa", stageOptions, a.status),
            }),
          ),
          formSection(
            "Observação",
            "Só a equipe vê. Sem dados sensíveis.",
            editForm({
              viewer: input.viewer,
              back,
              type: "activation.note",
              fields: { orderId: a.order.id },
              tone: "default",
              submit: "Salvar observação",
              body: textArea("note", "Observação", a.note, { max: MAX_ACTIVATION_NOTE, rows: 2 }),
            }),
          ),
        ], html`<a href="/loja/kernyx/pedido/${a.order.id}">Ver pedido</a>`);
      })
    : emptyState("Nenhuma ativação em aberto.", { mascot: "kex" })
}`;
}

export function healthBody(input: {
  stores: { tenant: Tenant; bots: BotBeat[] }[];
  pendingWebhooks: number;
  backups: { name: string; createdAt: Date; size: number }[];
  activations: { open: number; late: number };
  now: Date;
}): SafeHtml {
  const stopped = input.stores.flatMap((s) => {
    const wanted = [s.tenant.modules.includes("loja") ? "kex" : null, s.tenant.modules.includes("seguranca") ? "nyx" : null].filter(Boolean) as ("kex" | "nyx")[];
    return wanted
      .map((product) => ({ store: s.tenant, product, beat: s.bots.find((b) => b.product === product) }))
      .filter((x) => !x.beat?.online);
  });
  const latestBackup = input.backups[0];
  const backupOld = !latestBackup || input.now.getTime() - latestBackup.createdAt.getTime() > 26 * 3_600_000;
  return html`${pageHead({ eyebrow: "Central do Kernyx", title: "Saúde" })}
${kpis([
  { label: "Bots parados", value: String(stopped.length) },
  { label: "Avisos do Mercado Pago parados", value: String(input.pendingWebhooks), sub: "há mais de 2 minutos" },
  { label: "Ativações atrasadas", value: String(input.activations.late), sub: `${input.activations.open} em aberto` },
  { label: "Último backup", value: latestBackup ? formatRelative(latestBackup.createdAt, input.now) : "nenhum", sub: backupOld ? "mais de 26 h: confira" : "em dia" },
])}
${panel(
  "Bots sem sinal de vida",
  stopped.length
    ? dataTable(
        [{ label: "Loja", role: "main" }, { label: "Bot", role: "sub" }, { label: "Último sinal", num: true, role: "end" }],
        stopped.map((s) => [
          html`<a class="cell-name" href="${s.store.id === "kernyx" ? "/loja/kernyx" : `/central/loja/${s.store.id}`}">${s.store.id === "kernyx" ? "Kernyx (loja oficial)" : s.store.name}</a>`,
          s.product === "kex" ? "Kex (loja)" : "Nyx (segurança)",
          s.beat ? when(s.beat.lastAt, input.now) : html`<span class="faint">nunca</span>`,
        ]),
      )
    : html`<p class="quiet-text">Todos os bots estão dando sinal de vida.</p>`,
  { flush: true },
)}
${panel(
  "Backups da central",
  input.backups.length
    ? dataTable(
        [{ label: "Arquivo", role: "main" }, { label: "Quando", num: true, role: "sub" }, { label: "Tamanho", num: true, role: "end" }],
        input.backups.slice(0, 7).map((b) => [html`<span class="mono">${b.name}</span>`, formatDateTime(b.createdAt), `${(b.size / 1024 / 1024).toFixed(1).replace(".", ",")} MB`]),
      )
    : html`<p class="quiet-text">Nenhum backup encontrado nesta máquina.</p>`,
  { meta: backupOld ? status("mais de 26 horas sem backup", "bad") : null, flush: true },
)}`;
}
