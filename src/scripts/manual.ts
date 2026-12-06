// Gera o Manual oficial do Kernyx em PDF: npm run manual
//
// Fonte editável: docs/manual/capitulos/*.md (Markdown, em ordem pelo nome) e docs/manual/diagramas/*.svg.
// Partes geradas do próprio código, para nunca ficarem desatualizadas: parâmetros e permissões dos
// comandos, tabelas do banco, botões e formulários, tarefas automáticas, variáveis de ambiente,
// eventos do registro e mensagens de erro. O gerador falha se algum comando ficar sem documentação.
//
// Saída: docs/manual/Kernyx-Manual.pdf (e o .html ao lado, para conferir no navegador).
// Precisa do Microsoft Edge ou do Google Chrome (imprime o PDF sem abrir janela). CHROME_PATH escolhe outro.
import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { PermissionsBitField } from "discord.js";
import { AUDIT_LABELS } from "../modules/audit/audit.types.js";

const ROOT = process.cwd();
const DIR = join(ROOT, "docs", "manual");
const VERSION = "1.2";
const OUT_PDF = join(DIR, "Kernyx-Manual.pdf");
const OUT_HTML = join(DIR, "Kernyx-Manual.html");

// ---------------------------------------------------------------------
// Dados tirados do código
// ---------------------------------------------------------------------

interface CommandOption {
  type: number;
  name: string;
  description: string;
  required?: boolean;
  autocomplete?: boolean;
  choices?: { name: string; value: string | number }[];
  options?: CommandOption[];
  min_value?: number;
  max_value?: number;
  max_length?: number;
  channel_types?: number[];
}
interface CommandJson {
  name: string;
  description: string;
  options?: CommandOption[];
  default_member_permissions?: string | null;
}
interface LeafCommand {
  bot: "Kex" | "Nyx";
  path: string;
  description: string;
  visibleTo: string;
  options: CommandOption[];
}

const PERMISSION_NAMES: Record<string, string> = {
  Administrator: "Administrador",
  ManageGuild: "Gerenciar servidor",
  ManageChannels: "Gerenciar canais",
  ManageRoles: "Gerenciar cargos",
  ManageMessages: "Gerenciar mensagens",
  ManageWebhooks: "Gerenciar webhooks",
  ModerateMembers: "Castigar membros",
  KickMembers: "Expulsar membros",
  BanMembers: "Banir membros",
  ViewAuditLog: "Ver registro de auditoria",
  ViewChannel: "Ver canais",
  SendMessages: "Enviar mensagens",
  EmbedLinks: "Inserir links",
  AttachFiles: "Anexar arquivos",
  ReadMessageHistory: "Ver histórico de mensagens",
  MentionEveryone: "Mencionar @everyone, @here e todos os cargos",
};
const permissionNames = (bits: string): string =>
  new PermissionsBitField(BigInt(bits))
    .toArray()
    .map((p) => PERMISSION_NAMES[p] ?? p)
    .join(", ");

const OPTION_TYPES: Record<number, string> = {
  3: "texto",
  4: "número inteiro",
  5: "sim/não",
  6: "membro",
  7: "canal",
  8: "cargo",
  9: "membro ou cargo",
  10: "número",
  11: "arquivo",
};

function loadCommands(modulo: "loja" | "seguranca"): CommandJson[] {
  const result = spawnSync(`npx tsx src/scripts/manual-comandos.ts ${modulo}`, { cwd: ROOT, encoding: "utf8", shell: true });
  const line = result.stdout.split(/\r?\n/).find((l) => l.startsWith("["));
  if (!line) throw new Error(`Não consegui ler os comandos (${modulo}): ${result.stderr.slice(0, 500)}`);
  return JSON.parse(line) as CommandJson[];
}

function leafCommands(bot: "Kex" | "Nyx", list: CommandJson[]): LeafCommand[] {
  const leaves: LeafCommand[] = [];
  for (const command of list) {
    const visibleTo = command.default_member_permissions ? permissionNames(command.default_member_permissions) : "todos";
    const walk = (path: string, description: string, options: CommandOption[] | undefined) => {
      const subs = (options ?? []).filter((o) => o.type === 1 || o.type === 2);
      if (subs.length === 0) {
        leaves.push({ bot, path, description, visibleTo, options: options ?? [] });
        return;
      }
      for (const sub of subs) walk(`${path} ${sub.name}`, sub.description, sub.options);
    };
    walk(`/${command.name}`, command.description, command.options);
  }
  return leaves;
}

// ---------------------------------------------------------------------
// Markdown → HTML (o necessário para o manual)
// ---------------------------------------------------------------------

const escapeHtml = (value: string): string => value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

export function slugify(value: string): string {
  return (
    value
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .toLowerCase()
      .replace(/<[^>]+>/g, "")
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "") || "secao"
  );
}

function inline(raw: string): string {
  const codes: string[] = [];
  let text = raw.replace(/`([^`]+)`/g, (_, code: string) => {
    codes.push(`<code>${escapeHtml(code)}</code>`);
    return `\u0000${codes.length - 1}\u0000`;
  });
  text = escapeHtml(text);
  text = text.replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (_, label: string, href: string) => {
    if (/^https?:\/\//.test(href)) return `<a href="${href}">${label}</a>`;
    if (href.startsWith("#")) return `<a href="${href}">${label}</a>`;
    return `<span class="ref">${label}</span>`; // links para arquivos do projeto não funcionam no PDF
  });
  text = text.replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>");
  text = text.replace(/(^|[\s(])\*([^*\n]+)\*(?=[\s).,;:!?]|$)/g, "$1<em>$2</em>");
  text = text.replace(/(^|[\s(])_([^_\n]+)_(?=[\s).,;:!?]|$)/g, "$1<em>$2</em>");
  return text.replace(/\u0000(\d+)\u0000/g, (_, i: string) => codes[Number(i)]!);
}

interface Heading {
  level: number;
  id: string;
  text: string;
  chapter: number;
}

const CALLOUTS: [RegExp, string][] = [
  [/^⚖️/, "juridico"],
  [/^💼/, "comercial"],
  [/^⚠️/, "aviso"],
  [/^💡/, "dica"],
];

class Renderer {
  readonly headings: Heading[] = [];
  private readonly ids = new Set<string>();
  chapter = 0;

  constructor(private readonly directive: (name: string, arg: string) => string) {}

  private uniqueId(text: string): string {
    const base = slugify(text);
    let id = base;
    for (let n = 2; this.ids.has(id); n++) id = `${base}-${n}`;
    this.ids.add(id);
    return id;
  }

  render(markdown: string): string {
    const lines = markdown.replace(/\r\n/g, "\n").split("\n");
    const out: string[] = [];
    let i = 0;
    const isBlank = (l: string | undefined) => l === undefined || l.trim() === "";
    while (i < lines.length) {
      const line = lines[i]!;
      if (isBlank(line)) {
        i++;
        continue;
      }
      // Bloco de código
      if (line.startsWith("```")) {
        const body: string[] = [];
        i++;
        while (i < lines.length && !lines[i]!.startsWith("```")) body.push(lines[i++]!);
        i++;
        out.push(`<pre><code>${escapeHtml(body.join("\n"))}</code></pre>`);
        continue;
      }
      // Diretiva {{nome argumento}}
      const directive = /^\{\{\s*([\w-]+)\s*(.*?)\s*\}\}$/.exec(line.trim());
      if (directive) {
        out.push(this.directive(directive[1]!, directive[2]!));
        i++;
        continue;
      }
      // Título
      const heading = /^(#{1,4})\s+(.+)$/.exec(line);
      if (heading) {
        const level = heading[1]!.length;
        const text = heading[2]!.trim();
        if (level === 1) this.chapter++;
        const id = this.uniqueId(text);
        this.headings.push({ level, id, text, chapter: this.chapter });
        out.push(`<h${level} id="${id}">${inline(text)}</h${level}>`);
        i++;
        continue;
      }
      // HTML direto (diagramas, quadros especiais)
      if (/^<(div|figure|svg|section|p class|table|aside)/.test(line.trim())) {
        const body: string[] = [];
        while (i < lines.length && !isBlank(lines[i])) body.push(lines[i++]!);
        out.push(body.join("\n"));
        continue;
      }
      // Linha horizontal
      if (/^---+$/.test(line.trim())) {
        out.push("<hr>");
        i++;
        continue;
      }
      // Tabela
      if (line.trim().startsWith("|") && /^\s*\|?\s*:?-{3,}/.test(lines[i + 1] ?? "")) {
        const cells = (l: string) =>
          l
            .trim()
            .replace(/^\||\|$/g, "")
            .split(/(?<!\\)\|/)
            .map((c) => inline(c.trim().replace(/\\\|/g, "|")));
        const head = cells(line);
        i += 2;
        const rows: string[][] = [];
        while (i < lines.length && lines[i]!.trim().startsWith("|")) rows.push(cells(lines[i++]!));
        out.push(
          `<table><thead><tr>${head.map((c) => `<th>${c}</th>`).join("")}</tr></thead><tbody>${rows
            .map((r) => `<tr>${r.map((c) => `<td>${c}</td>`).join("")}</tr>`)
            .join("")}</tbody></table>`,
        );
        continue;
      }
      // Citação / quadro de destaque
      if (line.startsWith(">")) {
        const body: string[] = [];
        while (i < lines.length && lines[i]!.startsWith(">")) body.push(lines[i++]!.replace(/^>\s?/, ""));
        const kind = CALLOUTS.find(([re]) => re.test(body[0]?.replace(/^\*\*/, "") ?? ""))?.[1] ?? "nota";
        out.push(`<aside class="callout ${kind}">${this.render(body.join("\n"))}</aside>`);
        continue;
      }
      // Lista
      if (/^\s*([-*]|\d+\.)\s+/.test(line)) {
        const items: { indent: number; ordered: boolean; text: string }[] = [];
        while (i < lines.length && !isBlank(lines[i])) {
          const item = /^(\s*)([-*]|\d+\.)\s+(.*)$/.exec(lines[i]!);
          if (item) items.push({ indent: item[1]!.length, ordered: /\d/.test(item[2]!), text: item[3]! });
          else if (items.length > 0) items[items.length - 1]!.text += ` ${lines[i]!.trim()}`;
          i++;
        }
        out.push(renderList(items));
        continue;
      }
      // Parágrafo
      const body: string[] = [];
      while (
        i < lines.length &&
        !isBlank(lines[i]) &&
        !/^(#{1,4}\s|```|>|\s*([-*]|\d+\.)\s+|\{\{)/.test(lines[i]!) &&
        !(lines[i]!.trim().startsWith("|") && /^\s*\|?\s*:?-{3,}/.test(lines[i + 1] ?? ""))
      ) {
        body.push(lines[i++]!);
      }
      out.push(`<p>${inline(body.join(" "))}</p>`);
    }
    return out.join("\n");
  }
}

function renderList(items: { indent: number; ordered: boolean; text: string }[]): string {
  let html = "";
  const stack: { indent: number; tag: string }[] = [];
  for (const item of items) {
    while (stack.length > 0 && item.indent < stack[stack.length - 1]!.indent) html += `</li></${stack.pop()!.tag}>`;
    const top = stack[stack.length - 1];
    if (!top || item.indent > top.indent) {
      const tag = item.ordered ? "ol" : "ul";
      stack.push({ indent: item.indent, tag });
      html += `<${tag}>`;
    } else {
      html += "</li>";
    }
    html += `<li>${inline(item.text)}`;
  }
  while (stack.length > 0) html += `</li></${stack.pop()!.tag}>`;
  return html;
}

// ---------------------------------------------------------------------
// Partes geradas do código
// ---------------------------------------------------------------------

function optionDetails(o: CommandOption): string {
  const parts: string[] = [];
  if (o.choices) parts.push(`escolhas: ${o.choices.map((c) => `**${c.name}**`).join(" · ")}`);
  if (o.autocomplete) parts.push("sugere enquanto você digita");
  if (o.min_value !== undefined || o.max_value !== undefined) parts.push(`de ${o.min_value ?? "…"} a ${o.max_value ?? "…"}`);
  if (o.max_length) parts.push(`até ${o.max_length} caracteres`);
  return parts.join("; ");
}

function paramsTable(command: LeafCommand): string {
  const head = `<p class="cmd-meta"><span>Bot: <strong>${command.bot}</strong></span><span>Aparece para: <strong>${escapeHtml(command.visibleTo)}</strong></span></p>`;
  if (command.options.length === 0) return `${head}<p class="muted">Sem parâmetros.</p>`;
  const rows = command.options
    .map(
      (o) =>
        `<tr><td><code>${o.name}</code></td><td>${OPTION_TYPES[o.type] ?? o.type}</td><td>${o.required ? "sim" : "não"}</td><td>${inline(
          o.description,
        )}${optionDetails(o) ? `<br><span class="muted">${inline(optionDetails(o))}</span>` : ""}</td></tr>`,
    )
    .join("");
  return `${head}<table class="params"><thead><tr><th>Parâmetro</th><th>Tipo</th><th>Obrigatório</th><th>O que é</th></tr></thead><tbody>${rows}</tbody></table>`;
}

function commandSummary(leaves: LeafCommand[]): string {
  return `<table class="compact cmd-summary"><thead><tr><th>Comando</th><th>O que faz</th><th>Aparece para</th></tr></thead><tbody>${leaves
    .map((l) => `<tr><td><a href="#${slugify(l.path)}"><code>${l.path}</code></a></td><td>${inline(l.description)}</td><td>${escapeHtml(l.visibleTo)}</td></tr>`)
    .join("")}</tbody></table>`;
}

function databaseTables(): string {
  const schema = readFileSync(join(ROOT, "prisma", "schema.prisma"), "utf8");
  const blocks = [...schema.matchAll(/((?:^\/\/\/.*\n)*)^(model|enum) (\w+) \{\n([\s\S]*?)^\}/gm)];
  const html: string[] = [];
  for (const [, docs, kind, name, body] of blocks) {
    const doc = (docs ?? "").replace(/^\/\/\/\s?/gm, "").trim();
    const table = /@@map\("([^"]+)"\)/.exec(body!)?.[1];
    if (kind === "enum") {
      const values = body!
        .split("\n")
        .map((l) => /^\s*(\w+)\s*(?:\/\/\s*(.*))?$/.exec(l))
        .filter((m): m is RegExpExecArray => Boolean(m));
      html.push(
        `<h4 class="db">Lista de valores <code>${name}</code></h4>${doc ? `<p>${inline(doc)}</p>` : ""}<table class="compact db-enum"><tbody>${values
          .map((m) => `<tr><td><code>${m[1]}</code></td><td>${inline(m[2] ?? "")}</td></tr>`)
          .join("")}</tbody></table>`,
      );
      continue;
    }
    let pending: string[] = [];
    const rows: string[] = [];
    for (const line of body!.split("\n")) {
      const comment = /^\s*\/\/\/\s?(.*)$/.exec(line);
      if (comment) {
        pending.push(comment[1]!);
        continue;
      }
      const field = /^\s*(\w+)\s+([\w[\]?]+)(.*)$/.exec(line);
      if (!field || line.trim().startsWith("@@")) {
        pending = [];
        continue;
      }
      const [, fieldName, type, rest] = field;
      const column = /@map\("([^"]+)"\)/.exec(rest!)?.[1] ?? fieldName;
      const trailing = /\/\/\s*(.*)$/.exec(rest!)?.[1];
      const isRelation = /@relation/.test(rest!) || /^[A-Z]/.test(type!.replace(/[[\]?]/g, "")) && !/^(String|Int|Boolean|DateTime|Json|Bytes|Float|BigInt|Decimal)/.test(type!);
      if (isRelation) {
        pending = [];
        continue; // relações aparecem no diagrama do capítulo 8
      }
      const notes = [...pending, trailing ?? ""].filter(Boolean).join(" ");
      rows.push(`<tr><td><code>${column}</code></td><td>${escapeHtml(type!)}</td><td>${inline(notes)}</td></tr>`);
      pending = [];
    }
    html.push(
      `<h4 class="db">Tabela <code>${table ?? name}</code> <span class="muted">(${name})</span></h4>${doc ? `<p>${inline(doc)}</p>` : ""}<table class="compact db-table"><thead><tr><th>Coluna</th><th>Tipo</th><th>Observação</th></tr></thead><tbody>${rows.join("")}</tbody></table>`,
    );
  }
  return html.join("\n");
}

function interactionRoutes(): string {
  const router = readFileSync(join(ROOT, "src", "discord", "interactions", "router.ts"), "utf8");
  const sections: [string, string][] = [
    ["buttons", "Botões"],
    ["selects", "Menus de seleção"],
    ["modals", "Formulários"],
  ];
  const dmAreas = /DM_AREAS = new Set\(\[([^\]]*)\]/.exec(router)?.[1] ?? "";
  const dmKeys = /DM_KEYS = new Set\(\[([^\]]*)\]/.exec(router)?.[1] ?? "";
  const inDm = (key: string) => dmAreas.includes(`"${key.split(":")[0]}"`) || dmKeys.includes(`"${key}"`);
  return sections
    .map(([name, title]) => {
      const block = new RegExp(`const ${name}: Record<[^>]+>> = \\{([\\s\\S]*?)\\n\\};`).exec(router)?.[1] ?? "";
      const rows = [...block.matchAll(/"([^"]+)":\s*([\w.]+)/g)]
        .map(([, key, handler]) => `<tr><td><code>${key}</code></td><td><code>${handler}</code></td><td>${inDm(key!) ? "sim" : "não"}</td></tr>`)
        .join("");
      return `<h4 class="db">${title}</h4><table class="compact"><thead><tr><th>Identificador</th><th>Função</th><th>Funciona na DM</th></tr></thead><tbody>${rows}</tbody></table>`;
    })
    .join("\n");
}

function scheduledJobs(): string {
  const jobs = readFileSync(join(ROOT, "src", "discord", "jobs", "index.ts"), "utf8");
  const human = (expr: string) =>
    expr
      .replace(/\s/g, "")
      .replace(/^30_000$/, "30 segundos")
      .replace(/^MINUTE$/, "1 minuto")
      .replace(/^HOUR$/, "1 hora")
      .replace(/^(\d+)\*MINUTE$/, "$1 minutos")
      .replace(/^(\d+)\*HOUR$/, "$1 horas");
  const conditions = (cond: string) =>
    cond
      .replace(/hasModule\("loja"\)/g, "Kex")
      .replace(/hasModule\("seguranca"\)/g, "Nyx")
      .replace(/isCentral\(\)/g, "central do Kernyx")
      .replace(/env\.LICENSE_ENFORCED/g, "bots de clientes (licença ligada)")
      .replace(/env\.BACKUP_ENABLED/g, "backup ligado")
      .replace(/\s*&&\s*/g, " + ");
  const rows = [...jobs.matchAll(/^\s*(?:if \((.+?)\) )?every\(([^,]+), "([^"]+)"/gm)]
    .map(([, cond, interval, name]) => `<tr><td>${escapeHtml(name!)}</td><td>${human(interval!)}</td><td>${cond ? conditions(cond) : "todos os bots"}</td></tr>`)
    .join("");
  return `<table class="compact"><thead><tr><th>Tarefa</th><th>A cada</th><th>Em quais bots</th></tr></thead><tbody>${rows}</tbody></table>`;
}

function environmentVariables(): string {
  const lines = readFileSync(join(ROOT, ".env.example"), "utf8").split(/\r?\n/);
  const rows: string[] = [];
  let comments: string[] = [];
  // Variáveis em linhas seguidas (ex.: MP_CLIENT_ID e MP_CLIENT_SECRET) dividem o mesmo comentário.
  let previous: string | null = null;
  for (const line of lines) {
    if (/^#\s?-{5,}/.test(line)) {
      comments = [];
      previous = null;
      continue;
    }
    const comment = /^#\s?(.*)$/.exec(line);
    if (comment) {
      if (!/^[A-Z_]+=/.test(comment[1]!)) comments.push(comment[1]!);
      previous = null;
      continue;
    }
    const variable = /^([A-Z][A-Z0-9_]*)=/.exec(line);
    if (variable) {
      const description: string = comments.length > 0 ? comments.join(" ").replace(/\s+/g, " ").trim() : (previous ?? "");
      rows.push(`<tr><td><code>${variable[1]}</code></td><td>${inline(description)}</td></tr>`);
      previous = description;
      comments = [];
    } else if (line.trim() === "") {
      comments = [];
      previous = null;
    }
  }
  return `<table class="compact env-table"><thead><tr><th>Variável</th><th>Para que serve (do .env.example)</th></tr></thead><tbody>${rows.join("")}</tbody></table>`;
}

function errorMessages(): string {
  const groups = new Map<string, Set<string>>();
  const walk = (dir: string) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const path = join(dir, entry.name);
      if (entry.isDirectory()) {
        if (entry.name !== "generated") walk(path);
        continue;
      }
      if (!entry.name.endsWith(".ts")) continue;
      const source = readFileSync(path, "utf8");
      for (const m of source.matchAll(/new (?:BusinessRuleError|ValidationError|PermissionError|NotFoundError)\(\s*(["`])((?:\\.|(?!\1)[\s\S])*?)\1/g)) {
        const message = m[2]!.replace(/\$\{[^}]*\}/g, "…").replace(/\\n/g, " ").replace(/\\"/g, '"').replace(/\s+/g, " ").trim();
        const area = path.replace(/\\/g, "/").replace(/^.*\/src\//, "").replace(/\/[^/]+$/, "");
        if (!groups.has(area)) groups.set(area, new Set());
        groups.get(area)!.add(message);
      }
    }
  };
  walk(join(ROOT, "src"));
  return [...groups.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(
      ([area, messages]) =>
        `<h4 class="db"><code>${area}</code></h4><ul class="errors">${[...messages]
          .sort()
          .map((m) => `<li>${inline(m)}</li>`)
          .join("")}</ul>`,
    )
    .join("\n");
}

function auditEvents(): string {
  return `<table class="compact"><thead><tr><th>Evento</th><th>Como aparece</th></tr></thead><tbody>${Object.entries(AUDIT_LABELS)
    .map(([type, label]) => `<tr><td><code>${type}</code></td><td>${escapeHtml(label)}</td></tr>`)
    .join("")}</tbody></table>`;
}

function invitePermissions(): string {
  return `<table><thead><tr><th>Bot</th><th>Permissões pedidas no convite</th></tr></thead><tbody><tr><td><strong>Kex</strong> (<code>268692496</code>)</td><td>${permissionNames(
    "268692496",
  )}</td></tr><tr><td><strong>Nyx</strong> (<code>1100317060246</code>)</td><td>${permissionNames("1100317060246")}</td></tr></tbody></table>`;
}

// ---------------------------------------------------------------------
// PDF (Edge/Chrome sem janela) e números de página do sumário
// ---------------------------------------------------------------------

function findBrowser(): string {
  const candidates = [
    process.env.CHROME_PATH,
    "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe",
    "C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe",
    "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
    "/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge",
    "/usr/bin/google-chrome",
    "/usr/bin/chromium",
    "/usr/bin/chromium-browser",
    "/usr/bin/microsoft-edge",
  ].filter((c): c is string => Boolean(c));
  const found = candidates.find((c) => existsSync(c));
  if (!found) throw new Error("Não achei o Edge nem o Chrome. Instale um deles ou informe o caminho em CHROME_PATH.");
  return found;
}

/** Pausa síncrona (o gerador é um script em sequência, sem eventos). */
function sleep(ms: number): void {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
}

/**
 * No Windows, o Edge pode devolver o controle antes de terminar de gravar o PDF. Espera o arquivo
 * existir, terminar com %%EOF e parar de crescer; sem isso, o gerador leria o PDF da rodada anterior.
 */
function waitForPdf(pdfPath: string, timeoutMs = 120_000): void {
  const deadline = Date.now() + timeoutMs;
  let lastSize = -1;
  while (Date.now() < deadline) {
    const size = existsSync(pdfPath) ? statSync(pdfPath).size : -1;
    if (size > 0 && size === lastSize && readFileSync(pdfPath).subarray(-1024).toString("latin1").includes("%%EOF")) return;
    lastSize = size;
    sleep(500);
  }
  throw new Error("O navegador não terminou de gerar o PDF a tempo.");
}

function printPdf(browser: string, htmlPath: string, pdfPath: string): Buffer {
  const profile = mkdtempSync(join(tmpdir(), "kernyx-manual-"));
  rmSync(pdfPath, { force: true });
  try {
    execFileSync(
      browser,
      [
        "--headless=new",
        "--disable-gpu",
        "--no-first-run",
        "--no-pdf-header-footer",
        `--user-data-dir=${profile}`,
        "--virtual-time-budget=20000",
        `--print-to-pdf=${pdfPath}`,
        pathToFileURL(htmlPath).href,
      ],
      { stdio: "ignore", timeout: 180_000 },
    );
    waitForPdf(pdfPath);
  } finally {
    rmSync(profile, { recursive: true, force: true, maxRetries: 10, retryDelay: 500 });
  }
  return readFileSync(pdfPath);
}

/** Página (1, 2, ...) de cada destino interno (#id) do PDF gerado pelo Chrome. */
export function pageNumbersFromPdf(pdf: Buffer): Map<string, number> {
  const text = pdf.toString("latin1");
  const objects = new Map<number, string>();
  for (const m of text.matchAll(/(\d+) 0 obj\s*([\s\S]*?)endobj/g)) objects.set(Number(m[1]), m[2]!);
  const catalog = [...objects.values()].find((body) => /\/Type\s*\/Catalog/.test(body));
  if (!catalog) throw new Error("PDF sem catálogo.");
  const order: number[] = [];
  const walk = (num: number) => {
    const body = objects.get(num) ?? "";
    if (/\/Type\s*\/Pages\b/.test(body)) {
      const kids = /\/Kids\s*\[([^\]]*)\]/.exec(body)?.[1] ?? "";
      for (const kid of kids.matchAll(/(\d+) 0 R/g)) walk(Number(kid[1]));
    } else {
      order.push(num);
    }
  };
  walk(Number(/\/Pages\s+(\d+) 0 R/.exec(catalog)?.[1]));
  const pageOf = new Map(order.map((num, index) => [num, index + 1]));
  const result = new Map<string, number>();
  const destsRef = /\/Dests\s+(\d+) 0 R/.exec(catalog);
  const dests = destsRef ? (objects.get(Number(destsRef[1])) ?? "") : "";
  for (const m of dests.matchAll(/\/([A-Za-z0-9_.#-]+)\s*\[\s*(\d+) 0 R/g)) {
    const page = pageOf.get(Number(m[2]));
    if (page) result.set(m[1]!.replace(/#([0-9a-fA-F]{2})/g, (_, hex: string) => String.fromCharCode(Number.parseInt(hex, 16))), page);
  }
  // Árvore de nomes (PDFs grandes): (nome) [página ...]
  for (const body of objects.values()) {
    for (const m of body.matchAll(/\(([^)]+)\)\s*\[\s*(\d+) 0 R\s*\/XYZ/g)) {
      const page = pageOf.get(Number(m[2]));
      if (page && !result.has(m[1]!)) result.set(m[1]!, page);
    }
  }
  return result;
}

// ---------------------------------------------------------------------
// Montagem do livro
// ---------------------------------------------------------------------

function dataUri(path: string): string {
  const type = path.endsWith(".svg") ? "image/svg+xml" : "image/png";
  return `data:${type};base64,${readFileSync(path).toString("base64")}`;
}

function gitCommit(): string {
  const result = spawnSync("git", ["rev-parse", "--short", "HEAD"], { cwd: ROOT, encoding: "utf8" });
  // O próprio PDF e o HTML gerados não contam como alteração.
  const status = spawnSync("git", ["status", "--porcelain", "--", ".", ":!docs/manual/Kernyx-Manual.pdf", ":!docs/manual/Kernyx-Manual.html"], {
    cwd: ROOT,
    encoding: "utf8",
  });
  const dirty = status.stdout.trim() !== "";
  return result.status === 0 ? `${result.stdout.trim()}${dirty ? " + alterações locais" : ""}` : "sem Git";
}

function build(): void {
  const started = Date.now();
  const date = new Date().toLocaleDateString("pt-BR", { day: "numeric", month: "long", year: "numeric" });
  // Lido uma vez, antes de gerar: os arquivos do próprio manual mudam durante a geração.
  const commit = gitCommit();
  const leaves = [...leafCommands("Kex", loadCommands("loja")), ...leafCommands("Nyx", loadCommands("seguranca"))];
  // /ping e /ajuda existem nos dois bots: documentados uma vez, nas duas versões.
  const byPath = new Map<string, LeafCommand[]>();
  for (const leaf of leaves) byPath.set(leaf.path, [...(byPath.get(leaf.path) ?? []), leaf]);
  const documented = new Set<string>();

  const directive = (name: string, arg: string): string => {
    switch (name) {
      case "params": {
        const found = byPath.get(arg);
        if (!found) throw new Error(`{{params ${arg}}}: esse comando não existe no código.`);
        documented.add(arg);
        return found.map(paramsTable).join("");
      }
      case "resumo-comandos":
        return commandSummary(leaves.filter((l) => l.bot === (arg === "nyx" ? "Nyx" : "Kex")));
      case "diagrama": {
        const [file, caption] = arg.split("|").map((s) => s.trim());
        // Como imagem (e não SVG solto na página): os estilos de um diagrama não vazam para os outros.
        const svg = dataUri(join(DIR, "diagramas", `${file}.svg`));
        return `<figure class="diagram"><img src="${svg}" alt="${escapeHtml(caption ?? file ?? "diagrama")}">${caption ? `<figcaption>${inline(caption)}</figcaption>` : ""}</figure>`;
      }
      case "gerado": {
        const generators: Record<string, () => string> = {
          tabelas: databaseTables,
          rotas: interactionRoutes,
          tarefas: scheduledJobs,
          variaveis: environmentVariables,
          erros: errorMessages,
          auditoria: auditEvents,
          permissoes: invitePermissions,
        };
        const generate = generators[arg];
        if (!generate) throw new Error(`{{gerado ${arg}}}: parte desconhecida.`);
        return `<div class="generated">${generate()}</div>`;
      }
      case "indice-comandos":
        return "<!--INDICE-COMANDOS-->";
      default:
        throw new Error(`Diretiva desconhecida: {{${name} ${arg}}}`);
    }
  };

  const renderer = new Renderer(directive);
  const chaptersDir = join(DIR, "capitulos");
  const files = readdirSync(chaptersDir).filter((f) => f.endsWith(".md")).sort();
  const chapters = files.map((file) => {
    const before = renderer.chapter;
    const html = renderer.render(readFileSync(join(chaptersDir, file), "utf8"));
    const title = renderer.headings.find((h) => h.level === 1 && h.chapter === before + 1)?.text ?? file;
    return { file, html, title, number: before + 1 };
  });

  const missing = [...byPath.keys()].filter((path) => !documented.has(path));
  if (missing.length > 0 && !process.argv.includes("--sem-checagem")) {
    throw new Error(`Comandos sem documentação no capítulo de comandos: ${missing.join(", ")}`);
  }

  const toc = renderer.headings
    .filter((h) => h.level <= 2)
    .map(
      (h) =>
        `<a class="toc-${h.level}" href="#${h.id}"><span class="toc-title">${inline(h.text)}</span><span class="toc-dots"></span><span class="pg" data-for="${h.id}">000</span></a>`,
    )
    .join("\n");
  const commandIndex = renderer.headings
    .filter((h) => h.level === 3 && h.text.startsWith("/"))
    .sort((a, b) => a.text.localeCompare(b.text, "pt-BR"))
    .map(
      (h) =>
        `<a class="idx" href="#${h.id}"><code>${escapeHtml(h.text)}</code><span class="toc-dots"></span><span class="pg" data-for="${h.id}">000</span></a>`,
    )
    .join("\n");

  const pageRules = chapters
    .map(
      (c) =>
        `@page cap${c.number} { @top-right { content: "${c.title.replace(/"/g, "'")}"; } }\n.cap${c.number} { page: cap${c.number}; }`,
    )
    .join("\n");

  const img = (name: string) => dataUri(join(ROOT, "site", "img", name));
  const css = readFileSync(join(DIR, "estilo.css"), "utf8").replace("{{VERSAO}}", VERSION);
  const html = (pages: Map<string, number> | null) => {
    const fill = (s: string) =>
      s.replace(/<span class="pg" data-for="([^"]+)">000<\/span>/g, (_, id: string) => `<span class="pg" data-for="${id}">${pages?.get(id) ?? "000"}</span>`);
    return `<!doctype html>
<html lang="pt-BR"><head><meta charset="utf-8"><title>Manual oficial do Kernyx</title>
<link rel="preconnect" href="https://fonts.googleapis.com"><link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Figtree:ital,wght@0,400;0,500;0,600;0,700;1,400&family=Sora:wght@600;700;800&family=JetBrains+Mono:wght@400;600&display=swap">
<style>${css}\n${pageRules}</style></head><body>
<section class="cover">
  <div class="cover-art"><div class="kex-frame"><img src="${img("kex-retrato.png")}" alt=""></div><img class="nyx" src="${img("nyx-luz.png")}" alt=""></div>
  <div class="cover-text">
    <div class="brand">kernyx</div>
    <h1 class="cover-title">Manual oficial</h1>
    <p class="cover-sub">Kex, a loja. Nyx, a segurança.<br>Funcionamento, comandos, operação e arquitetura do ecossistema.</p>
    <dl class="cover-meta"><dt>Versão</dt><dd>${VERSION}</dd><dt>Atualizado em</dt><dd>${date}</dd><dt>Código de base</dt><dd>${escapeHtml(commit)}</dd></dl>
  </div>
</section>
<section class="toc"><h2 class="toc-head">Sumário</h2>${fill(toc)}<a class="toc-1" href="#indice-de-comandos"><span class="toc-title">Índice de comandos</span><span class="toc-dots"></span><span class="pg" data-for="indice-de-comandos">${pages?.get("indice-de-comandos") ?? "000"}</span></a></section>
${chapters.map((c) => `<section class="chapter cap${c.number}">${c.html.replace("<!--INDICE-COMANDOS-->", fill(commandIndex))}</section>`).join("\n")}
<section class="chapter index-cmds"><h1 id="indice-de-comandos">Índice de comandos</h1><p class="muted">Todos os comandos de barra, em ordem alfabética, com a página onde estão explicados.</p><div class="idx-list">${fill(commandIndex)}</div></section>
</body></html>`;
  };

  const browser = findBrowser();
  // 1ª passada: descobre a página de cada título; 2ª: escreve os números no sumário e no índice.
  writeFileSync(OUT_HTML, html(null), "utf8");
  let pages = pageNumbersFromPdf(printPdf(browser, OUT_HTML, OUT_PDF));
  for (let pass = 2; pass <= 3; pass++) {
    writeFileSync(OUT_HTML, html(pages), "utf8");
    const check = pageNumbersFromPdf(printPdf(browser, OUT_HTML, OUT_PDF));
    const moved = [...pages].filter(([id, page]) => check.get(id) !== page);
    pages = check;
    if (moved.length === 0) break;
    if (pass === 3) console.warn(`⚠️ ${moved.length} número(s) de página ainda mudaram. Rode de novo.`);
  }
  const totalPages = (readFileSync(OUT_PDF).toString("latin1").match(/\/Type\s*\/Page\b/g) ?? []).length;
  const missingPages = renderer.headings.filter((h) => h.level <= 2 && !pages.has(h.id)).map((h) => h.text);
  if (missingPages.length > 0) console.warn(`⚠️ Sem número de página: ${missingPages.slice(0, 5).join(", ")}`);
  console.log(
    `✅ Manual gerado: ${OUT_PDF}\n   ${chapters.length} capítulos, ${documented.size} de ${byPath.size} comandos documentados, ${totalPages} páginas (${Math.round((Date.now() - started) / 1000)} s).`,
  );
}

build();
