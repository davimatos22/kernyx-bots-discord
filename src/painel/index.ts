// Liga o painel web do Kernyx (npm run painel). Roda com o .env da central. Na hospedagem, o PM2 cuida
// dele ("kernyx-painel") e um proxy com HTTPS (ex.: Caddy) recebe painel.kernyxbot.com.br e repassa
// para esta porta.
import { env, isCentral, painelConfig } from "../config/env.js";
import { checkDatabaseConnection, prisma } from "../database/client.js";
import { logger } from "../lib/logger.js";
import { closeTenantDbs } from "../modules/tenants/tenant-registry.js";
import { discordAccessResolver } from "./access.js";
import { discordOAuth } from "./auth/oauth.js";
import { discordGuildDirectory } from "./guild-directory.js";
import { expireAllStoreCommands } from "./maintenance.js";
import { createPainelServer } from "./server.js";
import { closeAllPools, closeIdlePools } from "./stores.js";

async function main(): Promise<void> {
  await checkDatabaseConnection();
  const config = painelConfig();
  const url = config?.url ?? env.PAINEL_URL ?? `http://localhost:${env.PAINEL_PORT}`;
  if (!config) logger.warn("DISCORD_CLIENT_SECRET, PAINEL_URL ou SECRET_KEY faltando: o painel abre, mas o login fica desligado.");
  if (!isCentral()) logger.warn("O painel deve rodar com o .env da central (TENANT_ID=kernyx); sem isso, a visão do operador fica desligada.");

  const server = createPainelServer({
    config: { url, secure: url.startsWith("https://"), operators: config?.operators ?? [] },
    oauth: config ? discordOAuth({ clientId: config.clientId, clientSecret: config.clientSecret, redirectUri: `${url}/entrar/retorno` }) : null,
    access: discordAccessResolver(),
    directory: discordGuildDirectory(),
    central: isCentral(),
  });
  // Só na máquina: quem fala com a internet é o proxy com HTTPS.
  server.listen(env.PAINEL_PORT, "127.0.0.1", () => logger.info(`🖥️ Painel do Kernyx em ${url} (porta ${env.PAINEL_PORT}).`));
  setInterval(() => void closeIdlePools(), 5 * 60_000).unref();
  // Comandos vencidos de loja com o bot parado: vencem e perdem o conteúdo sensível mesmo assim.
  setInterval(() => void expireAllStoreCommands(), 30 * 60_000).unref();

  const shutdown = () => {
    server.close();
    void closeAllPools()
      .then(() => closeTenantDbs())
      .then(() => prisma.$disconnect())
      .finally(() => process.exit(0));
  };
  process.on("SIGINT", shutdown);
  process.on("SIGTERM", shutdown);
}

main().catch((err: unknown) => {
  logger.fatal({ err }, "Não foi possível ligar o painel do Kernyx.");
  process.exit(1);
});
