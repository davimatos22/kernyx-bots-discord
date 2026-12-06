// Backup do banco com o pg_dump (ferramenta oficial do PostgreSQL).
// Os arquivos ficam em storage/backups (configurável) e os mais antigos são apagados.
// Com BACKUP_WEBHOOK_URL, uma cópia criptografada vai para um canal privado do Discord (fora do servidor).
import { spawn, spawnSync } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, readdirSync, readFileSync, statSync, unlinkSync, writeFileSync } from "node:fs";
import { basename, join, resolve } from "node:path";
import { env } from "../config/env.js";
import { encryptFile } from "./crypto.js";

const FILE_PATTERN = /^loja-\d{4}-\d{2}-\d{2}_\d{2}-\d{2}\.dump$/;

/** Acha o pg_dump: variável PG_DUMP_PATH, PATH do sistema ou a instalação padrão no Windows. */
export function findPgDump(): string | null {
  if (env.PG_DUMP_PATH) return existsSync(env.PG_DUMP_PATH) ? env.PG_DUMP_PATH : null;
  const onPath = spawnSync("pg_dump", ["--version"], { stdio: "ignore" });
  if (onPath.status === 0) return "pg_dump";
  if (process.platform === "win32") {
    const base = "C:\\Program Files\\PostgreSQL";
    if (existsSync(base)) {
      const versions = readdirSync(base)
        .filter((v) => /^\d+$/.test(v))
        .sort((a, b) => Number(b) - Number(a));
      for (const version of versions) {
        const candidate = join(base, version, "bin", "pg_dump.exe");
        if (existsSync(candidate)) return candidate;
      }
    }
  }
  return null;
}

export function backupDir(): string {
  return resolve(env.BACKUP_DIR);
}

/** Backups existentes, do mais novo para o mais antigo. */
export function listBackups(): { name: string; path: string; createdAt: Date; size: number }[] {
  const dir = backupDir();
  if (!existsSync(dir)) return [];
  return readdirSync(dir)
    .filter((name) => FILE_PATTERN.test(name))
    .map((name) => {
      const path = join(dir, name);
      const stat = statSync(path);
      return { name, path, createdAt: stat.mtime, size: stat.size };
    })
    .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
}

function timestamp(date = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}_${pad(date.getHours())}-${pad(date.getMinutes())}`;
}

/**
 * Argumentos do pg_dump (a senha vai pela variável de ambiente, nunca aqui).
 * Loja de cliente (?schema=): só o schema dela. Central: tudo, menos os testes automáticos
 * (loja_test, loja_test_*) e as lojas dos clientes (cada cliente tem o próprio backup).
 */
export function pgDumpArgs(databaseUrl: string, path: string): string[] {
  const url = new URL(databaseUrl);
  const database = url.pathname.replace(/^\//, "");
  const args = ["-h", url.hostname, "-p", url.port || "5432", "-U", decodeURIComponent(url.username), "-d", database, "-F", "c", "-f", path];
  const schema = url.searchParams.get("schema");
  if (schema) args.push("-n", schema);
  else args.push("--exclude-schema=loja_test*", "--exclude-schema=cliente_*");
  return args;
}

/** Faz um backup completo e apaga os excedentes (mantém BACKUP_KEEP arquivos). */
export async function runDatabaseBackup(): Promise<{ path: string; size: number; removed: number }> {
  const pgDump = findPgDump();
  if (!pgDump) {
    throw new Error(
      "pg_dump não encontrado. Instale as ferramentas do PostgreSQL ou informe o caminho em PG_DUMP_PATH no .env.",
    );
  }

  const url = new URL(env.DATABASE_URL);
  const dir = backupDir();
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  // O mode acima só vale para pasta nova; a pasta que já existia também fica só para o dono (no Linux),
  // então o arquivo já nasce protegido enquanto o pg_dump escreve.
  chmodSync(dir, 0o700);
  const path = join(dir, `loja-${timestamp()}.dump`);
  const args = pgDumpArgs(env.DATABASE_URL, path);

  await new Promise<void>((resolvePromise, reject) => {
    // A senha vai pela variável de ambiente, nunca na linha de comando.
    const child = spawn(pgDump, args, { env: { ...process.env, PGPASSWORD: decodeURIComponent(url.password) }, stdio: ["ignore", "ignore", "pipe"] });
    let stderr = "";
    child.stderr.on("data", (chunk: Buffer) => (stderr += chunk.toString()));
    child.on("error", reject);
    child.on("close", (code) => (code === 0 ? resolvePromise() : reject(new Error(`pg_dump terminou com erro (${code}): ${stderr.trim()}`))));
  });

  // O backup tem dados de compradores: só o dono do processo lê (no Linux).
  chmodSync(path, 0o600);
  const removed = listBackups()
    .slice(env.BACKUP_KEEP)
    .map((old) => {
      unlinkSync(old.path);
      return old;
    }).length;
  return { path, size: statSync(path).size, removed };
}

/** Limite de arquivo de um webhook do Discord (10 MB), com folga. */
export const MAX_OFFSITE_BYTES = 9.5 * 1024 * 1024;

function megabytes(bytes: number): string {
  return `${(bytes / 1024 / 1024).toFixed(1).replace(".", ",")} MB`;
}

/** Cópias já enviadas ao canal (para apagar as antigas): <BACKUP_DIR>/copias-no-discord.json. */
interface OffsiteCopy {
  id: string;
  at: string;
}

function offsiteIndexPath(): string {
  return join(backupDir(), "copias-no-discord.json");
}

function readOffsiteIndex(): OffsiteCopy[] {
  try {
    const data = JSON.parse(readFileSync(offsiteIndexPath(), "utf8")) as unknown;
    return Array.isArray(data) ? data.filter((c): c is OffsiteCopy => typeof c?.id === "string" && typeof c?.at === "string") : [];
  } catch {
    return [];
  }
}

function writeOffsiteIndex(copies: OffsiteCopy[]): void {
  mkdirSync(backupDir(), { recursive: true });
  writeFileSync(offsiteIndexPath(), `${JSON.stringify(copies, null, 2)}\n`, "utf8");
}

/**
 * Guarda no canal só as BACKUP_KEEP cópias mais novas, como na pasta local (a política de privacidade
 * promete apagar as cópias antigas). Se o Discord falhar, tenta de novo no próximo backup.
 */
async function pruneOffsiteCopies(webhook: string, fetchImpl: typeof fetch): Promise<void> {
  // A lista está na ordem de envio: as últimas são as mais novas.
  const copies = readOffsiteIndex();
  const failed: OffsiteCopy[] = [];
  for (const old of copies.slice(0, -env.BACKUP_KEEP)) {
    const response = await fetchImpl(`${webhook}/messages/${old.id}`, { method: "DELETE" }).catch(() => null);
    if (!response || (!response.ok && response.status !== 404)) failed.push(old);
  }
  writeOffsiteIndex([...failed, ...copies.slice(-env.BACKUP_KEEP)]);
}

/**
 * Manda uma cópia criptografada do backup para o canal do BACKUP_WEBHOOK_URL e apaga as antigas.
 * "skipped": sem webhook configurado. "too_big": passou do limite do Discord (avisa no canal).
 * Os erros nunca incluem o link do webhook.
 */
export async function sendBackupOffsite(path: string, fetchImpl: typeof fetch = fetch): Promise<"sent" | "skipped" | "too_big"> {
  const webhook = env.BACKUP_WEBHOOK_URL;
  if (!webhook) return "skipped";
  if (!env.SECRET_KEY) throw new Error("Para guardar o backup fora do servidor, configure a SECRET_KEY (a cópia vai criptografada).");
  // Confere o tamanho antes de carregar: um backup enorme não cabe no Discord e só gastaria memória.
  const size = statSync(path).size;
  const encrypted = size + 1024 > MAX_OFFSITE_BYTES ? null : encryptFile(readFileSync(path));
  const tenant = env.TENANT_ID;
  const post = (body: string | FormData, headers?: Record<string, string>) =>
    fetchImpl(`${webhook}?wait=true`, { method: "POST", body, ...(headers ? { headers } : {}) });

  let response: Response;
  let result: "sent" | "too_big";
  if (!encrypted || encrypted.length > MAX_OFFSITE_BYTES) {
    result = "too_big";
    response = await post(
      JSON.stringify({
        content: `⚠️ O backup de **${tenant}** tem ${megabytes(encrypted?.length ?? size)} e passou do limite do Discord. Ele ficou só no servidor: copie à mão.`,
        allowed_mentions: { parse: [] },
      }),
      { "Content-Type": "application/json" },
    );
  } else {
    result = "sent";
    const form = new FormData();
    form.append(
      "payload_json",
      JSON.stringify({
        content: `💾 Backup de **${tenant}** · ${megabytes(encrypted.length)} · criptografado (abre com \`npm run db:backup -- --abrir ARQUIVO\`)`,
        allowed_mentions: { parse: [] },
        flags: 4096, // sem notificação
      }),
    );
    form.append("files[0]", new Blob([new Uint8Array(encrypted)]), `${tenant}-${basename(path)}.kbak`);
    response = await post(form);
  }
  if (!response.ok) throw new Error(`O Discord respondeu ${response.status} ao guardar a cópia do backup.`);
  if (result === "sent") {
    const message = (await response.json().catch(() => null)) as { id?: unknown } | null;
    if (typeof message?.id === "string") writeOffsiteIndex([...readOffsiteIndex(), { id: message.id, at: new Date().toISOString() }]);
    await pruneOffsiteCopies(webhook, fetchImpl);
  }
  return result;
}

/** O que a equipe precisa saber sobre a cópia fora do servidor. */
export type OffsiteNotice = { kind: "failed"; reason: string } | { kind: "too_big" } | { kind: "restored" };

/** Motivo da falha sem nenhum link (o link do webhook dá acesso ao canal). */
function safeReason(err: unknown): string {
  const message = err instanceof Error ? err.message : String(err);
  return message.replace(/https?:\/\/\S+/g, "[link oculto]").slice(0, 300);
}

/**
 * Manda as cópias e avisa a equipe sem repetir: a falha é avisada uma vez e o mesmo arquivo é reenviado
 * a cada `retry()` (de hora em hora) até dar certo ou sair um backup novo; a volta também é avisada.
 */
export function offsiteSender(notify: (notice: OffsiteNotice) => Promise<void>, fetchImpl: typeof fetch = fetch) {
  let pending: string | null = null;
  let failing = false;

  async function send(path: string): Promise<"sent" | "skipped" | "too_big" | "failed"> {
    let result: "sent" | "skipped" | "too_big";
    try {
      result = await sendBackupOffsite(path, fetchImpl);
    } catch (err) {
      pending = path;
      if (!failing) {
        failing = true;
        await notify({ kind: "failed", reason: safeReason(err) });
      }
      return "failed";
    }
    pending = null;
    if (failing) {
      failing = false;
      await notify({ kind: "restored" });
    }
    if (result === "too_big") await notify({ kind: "too_big" });
    return result;
  }

  return {
    send,
    /** Tenta de novo a cópia que falhou (se o arquivo ainda existir). */
    async retry(): Promise<"sent" | "skipped" | "too_big" | "failed" | null> {
      if (!pending) return null;
      if (!existsSync(pending)) {
        pending = null;
        return null;
      }
      return send(pending);
    },
  };
}
