// Registro da loja (o mesmo histórico do canal de logs), sorteios e cópias do servidor (só leitura).
import { AUDIT_LABELS } from "../../modules/audit/audit.types.js";
import { formatDateTime } from "../format.js";
import { html, type SafeHtml } from "../html.js";
import { auditLabel, plural, stripEmoji } from "../labels.js";
import { dataTable, emptyState, filters, pageHead, pager, panel, status, when } from "./components.js";

interface AuditRow {
  id: string;
  type: string;
  actorId: string | null;
  data: unknown;
  createdAt: Date;
}

/** Menções do Discord (<@id>, <@&cargo>, <#canal>) como texto: fora do Discord elas não viram nome. */
function plainMentions(text: string): string {
  return text.replace(/<@[!&]?(\d{17,20})>/g, "@$1").replace(/<#(\d{17,20})>/g, "#$1");
}

export function auditSummary(row: Pick<AuditRow, "type" | "data">): string {
  const summary = (row.data as { summary?: unknown } | null)?.summary;
  return typeof summary === "string" ? plainMentions(stripEmoji(summary) || summary) : auditLabel(row.type);
}

export function auditBody(input: { storeId: string; params: URLSearchParams; logs: AuditRow[]; page: number; hasNext: boolean; now?: Date }): SafeHtml {
  const base = `/loja/${input.storeId}/registro`;
  const p = input.params;
  const now = input.now ?? new Date();
  const types = Object.keys(AUDIT_LABELS)
    .map((value) => [value, auditLabel(value)] as const)
    .sort((a, b) => a[1].localeCompare(b[1], "pt-BR"));
  const filtered = Boolean(p.get("tipo") || p.get("pessoa"));
  return html`${pageHead({ title: "Registro" })}
${filters(
  base,
  html`<div class="field"><label for="f-tipo">Tipo</label><select id="f-tipo" name="tipo"><option value="">Todos</option>${types.map(
    ([value, label]) => html`<option value="${value}"${p.get("tipo") === value ? html` selected` : ""}>${label}</option>`,
  )}</select></div>
  <div class="field"><label for="f-pessoa">Pessoa (ID do Discord)</label><input id="f-pessoa" type="search" name="pessoa" value="${p.get("pessoa") ?? ""}"></div>`,
  filtered ? base : undefined,
)}
${panel(
  null,
  input.logs.length
    ? dataTable(
        [{ label: "Quando", num: true, role: "end" }, { label: "O quê", role: "sub" }, { label: "Quem" }, { label: "Detalhe", role: "main" }],
        input.logs.map((log) => [
          when(log.createdAt, now),
          auditLabel(log.type),
          !log.actorId || log.actorId === "system" ? html`<span class="faint">sistema</span>` : html`<span class="mono">${log.actorId}</span>`,
          html`<span class="cell-name">${auditSummary(log)}</span>`,
        ]),
      )
    : emptyState("Nada registrado com esses filtros."),
  { flush: true },
)}
${pager(base, p, input.page, input.hasNext)}`;
}

export function giveawaysBody(input: {
  giveaways: { id: string; prize: string; winnersCount: number; customersOnly: boolean; endsAt: Date; endedAt: Date | null; winnerIds: string[]; _count: { entries: number } }[];
  backups: { id: string; createdBy: string; roles: number; channels: number; createdAt: Date }[];
  now?: Date;
}): SafeHtml {
  const now = input.now ?? new Date();
  return html`${pageHead({ title: "Sorteios e cópias" })}
${panel(
  "Sorteios",
  input.giveaways.length
    ? dataTable(
        [
          { label: "Prêmio", role: "main" },
          { label: "Participantes", num: true, role: "sub" },
          { label: "Ganhadores", num: true },
          { label: "Termina", num: true, role: "end" },
          { label: "Situação", role: "end2" },
        ],
        input.giveaways.map((g) => [
          html`<span class="cell-name">${g.prize}</span>`,
          plural(g._count.entries, "participante", "participantes"),
          g.endedAt ? String(g.winnerIds.length) : `${g.winnersCount} a sortear`,
          formatDateTime(g.endedAt ?? g.endsAt),
          g.endedAt ? status("Encerrado", "off") : status(g.customersOnly ? "Em andamento · só clientes" : "Em andamento", "ok"),
        ]),
      )
    : html`<p class="quiet-text">Nenhum sorteio. Crie com /sorteio no Discord.</p>`,
  { flush: true },
)}
${panel(
  "Cópias do servidor",
  input.backups.length
    ? dataTable(
        [{ label: "Quando", num: true, role: "main" }, { label: "Cargos", num: true, role: "end" }, { label: "Canais", num: true, role: "end2" }, { label: "Feita por", role: "sub" }],
        input.backups.map((b) => [when(b.createdAt, now), plural(b.roles, "cargo", "cargos"), plural(b.channels, "canal", "canais"), b.createdBy === "system" ? "automática (Nyx)" : html`<span class="mono">${b.createdBy}</span>`]),
      )
    : html`<p class="quiet-text">Nenhuma cópia ainda. A Nyx faz uma por dia quando a proteção está ligada.</p>`,
  { flush: true },
)}`;
}
