// HTML do painel: todo valor interpolado passa por escapeHtml, a não ser que já seja um pedaço de HTML
// montado aqui (SafeHtml). Assim nenhum nome de produto, cliente ou mensagem vira código na página.
import { escapeHtml } from "../web/pages.js";

export { escapeHtml };

export class SafeHtml {
  constructor(readonly value: string) {}
  toString(): string {
    return this.value;
  }
}

/** HTML confiável (montado pelo próprio painel). Nunca use com texto vindo de fora. */
export function raw(value: string): SafeHtml {
  return new SafeHtml(value);
}

type Part = SafeHtml | string | number | boolean | null | undefined | Part[];

function render(value: Part): string {
  if (value === null || value === undefined || value === false || value === true) return "";
  if (value instanceof SafeHtml) return value.value;
  if (Array.isArray(value)) return value.map(render).join("");
  return escapeHtml(String(value));
}

/** Modelo de HTML: `html\`<p>${nome}</p>\`` escapa `nome`; listas e outros `html\`...\`` entram como estão. */
export function html(strings: TemplateStringsArray, ...values: Part[]): SafeHtml {
  let out = strings[0] ?? "";
  for (let i = 0; i < values.length; i++) out += render(values[i]!) + (strings[i + 1] ?? "");
  return new SafeHtml(out);
}
