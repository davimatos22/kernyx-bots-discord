// Segurança do servidor no painel (Nyx, só admin): moderação recente, números da verificação e as
// configurações que dá para mudar sem o Discord. Publicar o painel de verificação, trancar e restaurar
// cópias continuam no /seguranca (dependem de mexer em canais e cargos na hora).
import type { ModAction } from "../../generated/prisma/client.js";
import type { Settings } from "../../modules/settings/settings.definitions.js";
import type { Directory } from "../guild-directory.js";
import { html, type SafeHtml } from "../html.js";
import { MOD_ACTION } from "../labels.js";
import type { Viewer } from "./actions.js";
import { dataTable, emptyState, kpis, pageHead, panel, when } from "./components.js";
import { channelOptions, directoryMissing, editForm, formSection, selectField, textArea, textField } from "./editors.js";
import { icon } from "./icons.js";

export interface VerifyCounts {
  passed: number;
  failed: number;
  blocked: number;
  locked: number;
}

const row = (...fields: SafeHtml[]) => html`<div class="form-row">${fields}</div>`;
const yesNo = (name: string, label: string, value: boolean, hint?: string) => selectField(name, label, [["sim", "Ligado"], ["nao", "Desligado"]], value ? "sim" : "nao", hint);

export function securityBody(input: { viewer: Viewer | null; settings: Settings; directory: Directory | null; actions: ModAction[]; verify7d: VerifyCounts; now?: Date }): SafeHtml {
  const { settings: s, viewer, directory: dir } = input;
  const v = input.verify7d;
  const now = input.now ?? new Date();

  const settings = !viewer
    ? panel("Configurações", html`<p class="note">Com o plano vencido ou a loja suspensa, a segurança não pode ser mudada pelo painel.</p>`)
    : !dir
      ? panel("Configurações", directoryMissing)
      : panel(
          "Configurações",
          editForm({
            viewer,
            back: `/loja/${viewer.storeId}/seguranca`,
            type: "security.settings",
            submit: "Salvar segurança",
            note: "Publicar o painel de verificação, trancar a verificação e restaurar cópias do servidor continuam no /seguranca do Discord.",
            body: html`${[
              formSection(
                "Verificação",
                "Quem entra no servidor resolve um captcha antes de ver os canais.",
                row(
                  textField("verifyMinAccountDays", "Idade mínima da conta (dias)", String(s.verifyMinAccountDays), { type: "number", hint: "0 = sem limite." }),
                  textField("verifyRaidLimit", "Verificações por minuto que trancam", String(s.verifyRaidLimit), { type: "number", hint: "Ataque. 0 = desligado." }),
                ),
              ),
              formSection(
                "Boas-vindas",
                "Mensagem para quem chega e o aviso de quem saiu.",
                html`${row(
                  selectField("welcomeChannelId", "Canal de entrada", channelOptions(dir, "text", "— desligado —"), s.welcomeChannelId),
                  selectField("welcomeGeneralChannelId", 'Canal do "chegou" (depois de verificar)', channelOptions(dir, "text", "— nenhum —"), s.welcomeGeneralChannelId),
                )}${row(yesNo("welcomeLeave", "Avisar quem saiu", s.welcomeLeave))}${textArea("welcomeMessage", "Texto extra (opcional)", s.welcomeMessage, { max: 500, rows: 2 })}`,
              ),
              formSection(
                "Registro do servidor",
                "Mensagens apagadas e editadas, entradas, saídas e cargos. Só a equipe pode ver o canal.",
                selectField("serverLogChannelId", "Canal do registro", channelOptions(dir, "text", "— desligado —"), s.serverLogChannelId),
              ),
              formSection(
                "Proteção contra nuke",
                "Se alguém apagar canais ou cargos em massa, a Nyx tira as permissões dele. Ao ligar, ela faz a primeira cópia do servidor.",
                row(yesNo("antinukeEnabled", "Proteção", s.antinukeEnabled), textField("antinukeLimit", "Ações por minuto que disparam", String(s.antinukeLimit), { type: "number" })),
              ),
              formSection(
                "Moderação automática",
                "Apaga golpes, flood e links, e castiga quem insiste.",
                html`${row(
                  yesNo("automodEnabled", "Moderação automática", s.automodEnabled),
                  selectField("automodLinks", "Links", [["off", "Liberar todos"], ["invites", "Bloquear convites de outros servidores"], ["all", "Bloquear qualquer link"]], s.automodLinks),
                )}${row(yesNo("automodScam", "Apagar golpes", s.automodScam), yesNo("automodSpam", "Apagar flood", s.automodSpam))}${row(
                  textField("automodMentionLimit", "Menções que contam como spam", String(s.automodMentionLimit), { type: "number", hint: "0 = desligado." }),
                  textField("automodTimeoutMinutes", "Castigo (minutos)", String(s.automodTimeoutMinutes), { type: "number", hint: "0 = só apaga." }),
                  textField("modWarnLimit", "Avisos em 30 dias que viram castigo", String(s.modWarnLimit), { type: "number", hint: "0 = desligado." }),
                )}`,
              ),
            ]}`,
          }),
        );

  return html`${pageHead({ title: "Segurança" })}
${viewer && !viewer.botOnline ? html`<div class="banner banner-warning">${icon("alert")}<span>A Nyx está parada agora: as alterações ficam esperando por até 15 minutos.</span></div>` : ""}
${kpis([
  { label: "Verificados", value: String(v.passed), sub: "últimos 7 dias" },
  { label: "Erraram o captcha", value: String(v.failed), sub: "últimos 7 dias" },
  { label: "Contas novas barradas", value: String(v.blocked), sub: "últimos 7 dias" },
  { label: "Trancamentos por ataque", value: String(v.locked), sub: "últimos 7 dias" },
])}
${panel(
  "Moderação recente",
  input.actions.length
    ? dataTable(
        [{ label: "Quando", num: true, role: "end2" }, { label: "Ação", role: "end" }, { label: "Quem recebeu", role: "main" }, { label: "Por" }, { label: "Motivo", role: "sub" }],
        input.actions.map((a) => [
          when(a.createdAt, now),
          `${MOD_ACTION[a.type] ?? a.type}${a.durationMinutes ? ` · ${a.durationMinutes} min` : ""}`,
          html`<span class="cell-name">${a.targetName}</span>`,
          a.moderatorId === "system" ? "Nyx (automático)" : html`<span class="mono">${a.moderatorId}</span>`,
          a.reason ?? html`<span class="faint">—</span>`,
        ]),
      )
    : emptyState("Nenhuma ação de moderação registrada.", { mascot: "nyx" }),
  { flush: true },
)}
${settings}`;
}
