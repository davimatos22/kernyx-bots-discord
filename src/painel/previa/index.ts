// Prévia do painel só para desenvolvimento (npm run painel:previa): dados de exemplo, entrada sem Discord
// (escolhe-se quem ser: admin, equipe ou operador) e só em 127.0.0.1. Usa só schemas de teste
// (loja_test_previa*), nunca o banco da loja. Recusa ligar em produção ou com PAINEL_URL em https://.
// Nunca entra no PM2 (o ecosystem.config.cjs não a conhece).
import { existsSync, readFileSync } from "node:fs";
import dotenv from "dotenv";
import { previewDatabaseUrl, previewRefusal } from "./guarda.js";

const file = existsSync(".env") ? dotenv.parse(readFileSync(".env")) : {};
const refusal = previewRefusal({ NODE_ENV: process.env.NODE_ENV ?? file.NODE_ENV, PAINEL_URL: process.env.PAINEL_URL ?? file.PAINEL_URL });
if (refusal) {
  console.error(`❌ ${refusal}`);
  process.exit(1);
}
const databaseUrl = process.env.DATABASE_URL ?? file.DATABASE_URL;
if (!databaseUrl) {
  console.error("❌ Falta DATABASE_URL no .env (a prévia usa o mesmo PostgreSQL, num schema de teste).");
  process.exit(1);
}
// Antes de carregar o resto: o banco da prévia é um schema de teste e ela é a "central".
process.env.PREVIA_DATABASE_BASE = databaseUrl;
process.env.DATABASE_URL = previewDatabaseUrl(databaseUrl);
process.env.TENANT_ID = "kernyx";
process.env.LOG_LEVEL ??= "warn";

await import("./servidor.js");
