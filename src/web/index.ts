// Liga o site do Kernyx (npm run web). Na hospedagem, o PM2 cuida dele ("kernyx-web") e um proxy
// com HTTPS (ex.: Caddy) recebe o tráfego do domínio e repassa para esta porta.
import { env, mercadoPagoConfig } from "../config/env.js";
import { checkDatabaseConnection, prisma } from "../database/client.js";
import { logger } from "../lib/logger.js";
import { closeTenantDbs } from "../modules/tenants/tenant-registry.js";
import { createWebServer, redispatchPendingWebhooks } from "./server.js";

async function main(): Promise<void> {
  await checkDatabaseConnection();
  const config = mercadoPagoConfig();
  if (!config?.publicUrl) logger.warn("PUBLIC_URL, MP_CLIENT_ID, MP_CLIENT_SECRET ou SECRET_KEY faltando: a conexão do Mercado Pago fica desligada.");
  if (!config?.webhookSecret) logger.warn("MP_WEBHOOK_SECRET faltando: os avisos do Mercado Pago serão recusados (os bots conferem sozinhos a cada 30 s).");

  const server = createWebServer();
  // Só na máquina: quem fala com a internet é o proxy com HTTPS.
  server.listen(env.WEB_PORT, "127.0.0.1", () => logger.info(`🌐 Site do Kernyx ouvindo em 127.0.0.1:${env.WEB_PORT}.`));
  // Avisos que ficaram para trás (o site reiniciou entre gravar e avisar os bots).
  setInterval(() => {
    redispatchPendingWebhooks().catch((err: unknown) => logger.warn({ err }, "Falha ao reenviar avisos pendentes."));
  }, 60_000).unref();

  const shutdown = () => {
    server.close();
    void closeTenantDbs()
      .then(() => prisma.$disconnect())
      .finally(() => process.exit(0));
  };
  process.on("SIGINT", shutdown);
  process.on("SIGTERM", shutdown);
}

main().catch((err: unknown) => {
  logger.fatal({ err }, "Não foi possível ligar o site do Kernyx.");
  process.exit(1);
});
