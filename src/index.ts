// Ponto de partida do bot: valida a configuração, conecta ao banco e ao Discord.
import { Events } from "discord.js";
import { env, hasModule, isCentral } from "./config/env.js";
import { checkDatabaseConnection, prisma } from "./database/client.js";
import { refreshBrandedMessages, syncBrandIcons } from "./discord/branding.js";
import { loadCartChannels } from "./discord/cart-channels.js";
import { createDiscordClient, detectGatewayAccess } from "./discord/client.js";
import { registerChannelDeleteEvent } from "./discord/events/channel-delete.js";
import { registerGuildGuard } from "./discord/events/guild-guard.js";
import { registerGuildJoin } from "./discord/events/guild-join.js";
import { registerAutomod } from "./discord/moderation.js";
import { registerRestockAlerts } from "./discord/shop-reminders.js";
import { registerServerLog } from "./discord/server-log.js";
import { registerAntiNuke, rememberKernyxBot } from "./discord/antinuke.js";
import { registerWelcomeEvents } from "./discord/welcome.js";
import { registerInteractionEvent, waitForInteractions } from "./discord/events/interaction-create.js";
import { registerReadyEvent } from "./discord/events/ready.js";
import { registerDiscordLogSink } from "./discord/log-sink.js";
import { startJobs, stopJobs } from "./discord/jobs/index.js";
import { listenForPaymentNotices } from "./discord/automatic-payments.js";
import { listenForDashboardCommands } from "./discord/dashboard-commands.js";
import { registerProductPostsAutoRefresh } from "./discord/product-posts.js";
import { registerStorePanelAutoRefresh } from "./discord/store-panel.js";
import { acquireInstanceLock, releaseInstanceLock } from "./lib/instance-lock.js";
import { closeTenantDbs } from "./modules/tenants/tenant-registry.js";
import { logger } from "./lib/logger.js";

async function main(): Promise<void> {
  logger.info(`🚀 Iniciando loja-bot (ambiente: ${env.NODE_ENV})...`);
  if (isCentral()) logger.info("🏛️ Central do Kernyx (TENANT_ID=kernyx).");
  else if (env.TENANT_ID === "loja-propria") {
    // Sem a linha, a central vira uma loja comum sem aviso: licenças e monitor dos clientes param.
    logger.warn("Sem TENANT_ID no .env: rodando como loja própria (sem licenças e sem monitor). Na central do Kernyx, use TENANT_ID=kernyx.");
  } else logger.info(`🏪 Loja do cliente "${env.TENANT_ID}".`);

  try {
    await checkDatabaseConnection();
    logger.info("🗄️ Banco de dados conectado.");
    await loadCartChannels();
    if (!(await acquireInstanceLock(env.DATABASE_URL, env.DISCORD_CLIENT_ID))) {
      logger.fatal(
        "Já tem outra cópia deste bot ligada (outro terminal ou o PM2). Feche a outra antes: com duas, os cliques dão erro.",
      );
      await prisma.$disconnect().catch(() => undefined);
      process.exit(1);
    }
  } catch (err) {
    logger.fatal(
      { err },
      "Não foi possível conectar ao banco de dados. Verifique se o PostgreSQL está rodando e se DATABASE_URL no .env está correto.",
    );
    process.exit(1);
  }

  const access = await detectGatewayAccess();
  if (hasModule("seguranca") && (!access.members || !access.messageContent)) {
    logger.warn(
      "Algumas proteções estão desligadas porque faltam permissões especiais no Developer Portal (aba Bot): " +
        [!access.members && "Server Members Intent (boas-vindas)", !access.messageContent && "Message Content Intent (anti-spam)"]
          .filter(Boolean)
          .join(" e ") +
        ". Ligue e reinicie o bot.",
    );
  }
  const client = createDiscordClient();
  let stopPaymentNotices: (() => Promise<void>) | undefined;
  let stopDashboardCommands: (() => Promise<void>) | undefined;
  registerReadyEvent(client);
  registerInteractionEvent(client);
  registerChannelDeleteEvent(client);
  registerDiscordLogSink(client);
  if (hasModule("loja")) {
    registerRestockAlerts(client);
    registerStorePanelAutoRefresh(client);
    registerProductPostsAutoRefresh(client);
  }
  registerGuildGuard(client);
  registerGuildJoin(client);
  if (hasModule("seguranca")) {
    registerWelcomeEvents(client);
    registerAutomod(client);
    registerServerLog(client);
    registerAntiNuke(client);
  }
  client.once(Events.ClientReady, () => {
    startJobs(client);
    // Avisos de pagamento que o site do Kernyx recebe do Mercado Pago (só a loja usa).
    if (hasModule("loja")) stopPaymentNotices = listenForPaymentNotices(client);
    // Ações pedidas pelo painel web (fila no banco da loja).
    stopDashboardCommands = listenForDashboardCommands(client);
    if (client.user) void rememberKernyxBot(client.user.id).catch(() => undefined);
    // Ícones e personagens no Discord; depois, os painéis já publicados ganham o visual atual
    // (assim uma atualização do bot aparece neles sem precisar publicar de novo).
    void syncBrandIcons(client).then(() => refreshBrandedMessages(client));
  });

  client.on(Events.Error, (err) => logger.error({ err }, "Erro no cliente do Discord."));
  client.on(Events.Warn, (message) => logger.warn(message));

  let shuttingDown = false;
  const shutdown = async (signal: string) => {
    if (shuttingDown) return;
    shuttingDown = true;
    logger.info(`Recebido ${signal}. Desligando com segurança...`);
    // Para as rotinas, termina os cliques em andamento (ex.: uma entrega) e só então desconecta.
    stopJobs();
    await stopPaymentNotices?.().catch(() => undefined);
    await stopDashboardCommands?.().catch(() => undefined);
    await waitForInteractions(8_000);
    await client.destroy().catch(() => undefined);
    await closeTenantDbs().catch(() => undefined);
    await releaseInstanceLock();
    await prisma.$disconnect().catch(() => undefined);
    process.exit(0);
  };
  process.on("SIGINT", () => void shutdown("SIGINT"));
  process.on("SIGTERM", () => void shutdown("SIGTERM"));

  try {
    await client.login(env.DISCORD_TOKEN);
  } catch (err) {
    logger.fatal(
      { err },
      "Não foi possível entrar no Discord. Confira o DISCORD_TOKEN no .env (gere um novo no Developer Portal se necessário).",
    );
    await prisma.$disconnect().catch(() => undefined);
    process.exit(1);
  }
}

process.on("unhandledRejection", (reason) => {
  logger.error({ err: reason }, "Promise rejeitada sem tratamento.");
});
process.on("uncaughtException", (err) => {
  logger.fatal({ err }, "Erro fatal não tratado. Encerrando.");
  process.exit(1);
});

void main();
