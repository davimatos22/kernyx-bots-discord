// Impede dois bots iguais ligados ao mesmo tempo (ex.: o mesmo token num terminal e no PM2).
// Com duas cópias, as duas recebem cada clique: uma responde e a outra dá erro,
// e as tarefas automáticas rodam em dobro. A trava fica no PostgreSQL, por aplicativo.
import pg from "pg";
import { logger } from "./logger.js";

let holder: pg.Client | null = null;

/**
 * Tenta pegar a trava deste aplicativo. Espera um pouco antes de desistir, porque
 * ao reiniciar (tsx watch, PM2) a cópia anterior leva alguns segundos para fechar.
 */
export async function acquireInstanceLock(databaseUrl: string, appId: string, waitMs = 20_000): Promise<boolean> {
  const url = new URL(databaseUrl);
  url.searchParams.delete("schema"); // opção do Prisma, o PostgreSQL não conhece
  const client = new pg.Client({ connectionString: url.toString() });
  await client.connect();
  const deadline = Date.now() + waitMs;
  for (;;) {
    const { rows } = await client.query<{ ok: boolean }>(
      "SELECT pg_try_advisory_lock(hashtext('kernyx-bot'), hashtext($1)) AS ok",
      [appId],
    );
    if (rows[0]?.ok) {
      holder = client;
      // Se a conexão cair, a trava se perde: melhor reiniciar do que rodar sem ela.
      client.on("error", (err) => {
        logger.fatal({ err }, "Perdi a conexão que garante uma cópia só do bot. Reiniciando.");
        process.exit(1);
      });
      return true;
    }
    if (Date.now() >= deadline) {
      await client.end().catch(() => undefined);
      return false;
    }
    await new Promise((resolve) => setTimeout(resolve, 2_000));
  }
}

export async function releaseInstanceLock(): Promise<void> {
  await holder?.end().catch(() => undefined);
  holder = null;
}
