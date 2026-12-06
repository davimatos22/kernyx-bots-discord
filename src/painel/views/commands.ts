// Acompanhamento de uma ação pedida pelo painel: enviada ao bot → fazendo → feita (ou deu erro). O JS
// consulta a cada instante e troca o texto; sem JS, basta recarregar.
import type { DashboardCommand } from "../../modules/dashboard-commands/command.service.js";
import { formatDateTime } from "../format.js";
import { html, raw, type SafeHtml } from "../html.js";
import { pageHead, panel } from "./components.js";
import { icon } from "./icons.js";

export function commandBody(input: {
  storeId: string;
  command: DashboardCommand;
  label: string;
  back: string;
  botOnline: boolean;
  /** Link devolvido pelo bot (ex.: o anúncio publicado). */
  link?: { href: string; label: string } | null;
}): SafeHtml {
  const c = input.command;
  const waiting = c.status === "PENDING" || c.status === "RUNNING";
  const done = c.status === "DONE";
  const step = (label: string, state: "done" | "now" | "fail" | "") =>
    html`<li${state ? raw(` class="${state}"`) : ""}><span class="dot ${state === "fail" ? "dot-bad" : state === "now" ? "dot-info" : state === "done" ? "dot-ok" : "dot-off"}" aria-hidden="true"></span>${label}</li>`;
  const steps = html`<ol class="steps" aria-label="Andamento">${step("Enviado ao bot", c.status === "PENDING" ? "now" : "done")}${step(
    "Fazendo",
    c.status === "RUNNING" ? "now" : c.status === "PENDING" ? "" : "done",
  )}${step(done ? "Feito" : c.status === "EXPIRED" ? "Venceu" : c.status === "FAILED" ? "Não deu certo" : "Feito", done ? "now" : waiting ? "" : "fail")}</ol>`;
  const text = waiting
    ? c.status === "RUNNING"
      ? "O bot da loja está fazendo isso agora…"
      : "Enviado ao bot da loja. Isso costuma levar poucos segundos."
    : (c.message ?? (done ? "Pronto." : "Não deu certo."));
  const tone = done ? "ok" : waiting ? "wait" : "bad";
  return html`${pageHead({ back: { href: input.back, label: "Voltar" }, title: input.label })}
${panel(
  null,
  html`<div class="command">${steps}
<div class="result result-${tone} status-box"${waiting ? html` data-command="/loja/${input.storeId}/comando/${c.id}" data-back="${input.back}"` : ""} role="status">${icon(done ? "check" : waiting ? "clock" : "x")}<p>${text}</p></div>
${waiting && !input.botOnline ? html`<div class="banner banner-warning">${icon("alert")}<span>O bot da loja parece estar desligado. A ação espera até ${formatDateTime(c.expiresAt)}; se ele não voltar até lá, nada é feito.</span></div>` : ""}
${input.link ? html`<p><a class="btn btn-primary" href="${input.link.href}" target="_blank" rel="noopener noreferrer">${input.link.label}${icon("external")}</a></p>` : ""}
<p class="faint small">Pedido em ${formatDateTime(c.createdAt)}${c.finishedAt ? ` · concluído em ${formatDateTime(c.finishedAt)}` : ""}${c.errorCode?.startsWith("ERR-") ? ` · código ${c.errorCode}` : ""}</p>
<div class="actions"><a class="btn" href="${input.back}">${icon("back")}Voltar</a>${waiting ? html`<a class="btn" href="/loja/${input.storeId}/comando/${c.id}?voltar=${encodeURIComponent(input.back)}">Atualizar</a>` : ""}</div></div>`,
)}`;
}
