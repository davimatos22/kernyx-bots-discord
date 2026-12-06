// Ensaio de restauração do backup: npm run backup:ensaio  (uma vez por mês; IMPLANTACAO.md §6)
// Faz um pg_dump igual ao do bot, restaura num banco DESCARTÁVEL novo e compara a quantidade de linhas
// de cada tabela. Não toca no banco de verdade (só leitura) e, no fim, apaga o banco descartável e o
// arquivo do ensaio. Não imprime endereço, usuário nem senha.
// Loja de um cliente: ENV_FILE=clients/<id>/.env npm run backup:ensaio
import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import pg from "pg";
import { env } from "../config/env.js";
import { findPgDump, pgDumpArgs } from "../lib/backup.js";

const ENSAIO_DB = "kernyx_ensaio_restauracao";
const workDir = mkdtempSync(join(tmpdir(), "kernyx-ensaio-"));
const dumpPath = join(workDir, "ensaio-restauracao.dump");

const source = new URL(env.DATABASE_URL);
const password = decodeURIComponent(source.password);
const pgDump = findPgDump();
if (!pgDump) throw new Error("pg_dump não encontrado");
const pgRestore = pgDump === "pg_dump" ? "pg_restore" : join(dirname(pgDump), "pg_restore.exe");

function run(cmd: string, args: string[]): void {
  const started = Date.now();
  const result = spawnSync(cmd, args, { env: { ...process.env, PGPASSWORD: password }, encoding: "utf8" });
  if (result.status !== 0) throw new Error(`${cmd.split(/[\\/]/).pop()} falhou (${result.status}): ${(result.stderr ?? "").split("\n").slice(0, 5).join(" | ")}`);
  console.log(`  ${cmd.split(/[\\/]/).pop()} ok em ${((Date.now() - started) / 1000).toFixed(1)} s`);
}

function clientFor(database: string): pg.Client {
  return new pg.Client({ host: source.hostname, port: Number(source.port || 5432), user: decodeURIComponent(source.username), password, database });
}

async function counts(database: string, schemas: string[]): Promise<Map<string, number>> {
  const db = clientFor(database);
  await db.connect();
  const out = new Map<string, number>();
  try {
    const tables = await db.query<{ table_schema: string; table_name: string }>(
      "SELECT table_schema, table_name FROM information_schema.tables WHERE table_type = 'BASE TABLE' AND table_schema = ANY($1) ORDER BY 1, 2",
      [schemas],
    );
    for (const t of tables.rows) {
      const r = await db.query<{ n: string }>(`SELECT count(*)::text AS n FROM "${t.table_schema}"."${t.table_name}"`);
      out.set(`${t.table_schema}.${t.table_name}`, Number(r.rows[0]!.n));
    }
  } finally {
    await db.end();
  }
  return out;
}

const sourceDb = source.pathname.replace(/^\//, "");
const admin = clientFor(sourceDb);
await admin.connect();
const schemaParam = source.searchParams.get("schema");
const schemas = schemaParam
  ? [schemaParam]
  : (
      await admin.query<{ nspname: string }>(
        "SELECT nspname FROM pg_namespace WHERE nspname NOT LIKE 'pg\\_%' AND nspname <> 'information_schema' AND nspname NOT LIKE 'loja\\_test%' AND nspname NOT LIKE 'cliente\\_%'",
      )
    ).rows.map((r) => r.nspname);
console.log(`Schemas no backup: ${schemas.join(", ")}`);

const exists = await admin.query("SELECT 1 FROM pg_database WHERE datname = $1", [ENSAIO_DB]);
if (exists.rowCount) throw new Error(`O banco ${ENSAIO_DB} já existe; confira antes de rodar de novo.`);

try {
  console.log("1) Backup (mesmos argumentos do bot):");
  run(pgDump, pgDumpArgs(env.DATABASE_URL, dumpPath));
  console.log(`  arquivo: ${(statSync(dumpPath).size / 1024).toFixed(0)} KB`);
  const before = await counts(sourceDb, schemas);

  console.log(`2) Banco descartável novo (${ENSAIO_DB}) e restauração (comando do IMPLANTACAO.md):`);
  await admin.query(`CREATE DATABASE ${ENSAIO_DB}`);
  const target = new URL(env.DATABASE_URL);
  target.pathname = `/${ENSAIO_DB}`;
  target.search = "";
  run(pgRestore, ["--clean", "--if-exists", "--no-owner", "-h", target.hostname, "-p", target.port || "5432", "-U", decodeURIComponent(target.username), "-d", ENSAIO_DB, dumpPath]);

  console.log("3) Comparação linha a linha por tabela:");
  const after = await counts(ENSAIO_DB, schemas);
  let total = 0;
  const diffs: string[] = [];
  for (const [table, n] of before) {
    total += n;
    if (after.get(table) !== n) diffs.push(`${table}: original ${n}, restaurado ${after.get(table) ?? "faltando"}`);
  }
  for (const table of after.keys()) if (!before.has(table)) diffs.push(`${table}: só no restaurado`);
  console.log(`  ${before.size} tabelas, ${total} linhas no original; ${after.size} tabelas no restaurado.`);
  console.log(diffs.length === 0 ? "  RESULTADO: tudo igual." : `  DIFERENÇAS (podem ser gravações feitas pelos bots durante o ensaio):\n  - ${diffs.join("\n  - ")}`);
} finally {
  console.log("4) Limpeza do ensaio:");
  await admin.query(`DROP DATABASE IF EXISTS ${ENSAIO_DB}`).catch((err: unknown) => console.log(`  não consegui apagar o banco do ensaio: ${String(err)}`));
  if (existsSync(workDir)) rmSync(workDir, { recursive: true });
  console.log("  banco descartável e arquivo do ensaio apagados.");
  await admin.end();
}
