// Conexão com o PostgreSQL usando o Prisma (com o driver "pg").
import { PrismaPg } from "@prisma/adapter-pg";
import { Prisma, PrismaClient } from "../generated/prisma/client.js";
import { env } from "../config/env.js";

// "?schema=nome" no endereço do banco escolhe outro schema (os testes e cada cliente do Kernyx).
// O search_path garante que até as consultas SQL escritas à mão usem esse schema.
export function createPrismaClient(databaseUrl: string, options: { max?: number } = {}): PrismaClient {
  const schema = new URL(databaseUrl).searchParams.get("schema") ?? undefined;
  if (schema && !/^[a-z_][a-z0-9_]*$/i.test(schema)) throw new Error("Nome de schema inválido em DATABASE_URL.");
  // Cada bot é um processo e todos usam o mesmo PostgreSQL: poucas conexões por processo (padrão do
  // PostgreSQL: 100 no total). Tempos-limite evitam que uma consulta presa trave as rotinas para sempre.
  const pgOptions = [schema ? `-c search_path=${schema}` : "", "-c statement_timeout=60000"].filter(Boolean).join(" ");
  const adapter = new PrismaPg(
    { connectionString: databaseUrl, options: pgOptions, max: options.max ?? 5, connectionTimeoutMillis: 15_000, idleTimeoutMillis: 60_000 },
    schema ? { schema } : undefined,
  );
  return new PrismaClient({ adapter });
}

export const prisma = createPrismaClient(env.DATABASE_URL);

/** Cliente usado dentro de uma transação (prisma.$transaction). */
export type Tx = Prisma.TransactionClient;
/** Aceita tanto o cliente normal quanto o de transação. */
export type Db = PrismaClient | Tx;

export async function checkDatabaseConnection(): Promise<void> {
  await prisma.$queryRaw`SELECT 1`;
}

export function isUniqueConstraintError(error: unknown): boolean {
  return error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002";
}

/** Opções padrão para transações: evita que fiquem presas por muito tempo. */
export const TX_OPTIONS = { maxWait: 5_000, timeout: 15_000 } as const;
