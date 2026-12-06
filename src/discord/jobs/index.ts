// Tarefas automáticas do bot (rodam enquanto ele estiver ligado).
import { type Client, Status } from "discord.js";
import { env, hasModule, isCentral } from "../../config/env.js";
import { purgeExpiredTranscripts } from "../../modules/tickets/transcript.service.js";
import { dailyServerBackup } from "../antinuke.js";
import { backupIfDue } from "../db-backup.js";
import { checkCartChannels } from "../cart-channels.js";
import { checkOrderChannels } from "../order-channels.js";
import { runActivationAlerts } from "../activations.js";
import { runAutomaticPaymentJobs, runIntegrationMaintenance } from "../automatic-payments.js";
import { warnAboutLicense } from "../license-notices.js";
import { checkClientBots } from "../bot-monitor.js";
import { checkClientStores } from "../store-watch.js";
import { beat } from "../../modules/tenants/heartbeat.js";
import { syncAllTenantLicenses } from "../../modules/licenses/license-sync.service.js";
import { runRoleGrantJobs } from "../role-grants.js";
import { remindAbandonedCarts } from "../shop-reminders.js";
import { endDueGiveaways } from "../giveaways.js";
import { endExpiredPromos } from "../../modules/products/product.service.js";
import { reopenExpiredLock } from "../security.js";
import { checkInactiveTickets, sweepClosedTicketChannels } from "../tickets.js";
import { logger } from "../../lib/logger.js";
import { logJobError, runOrderJobs } from "./order-jobs.js";

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;

/** Timers de todas as rotinas (para parar tudo ao desligar o bot). */
const timers = new Set<NodeJS.Timeout>();

/**
 * Executa a tarefa a cada `intervalMs`, sem sobrepor execuções. Uma rodada que passa de
 * `stuckAfterMs` (padrão: 5 intervalos, no mínimo 10 minutos) é avisada no log de erro uma vez:
 * sem isso, uma rodada travada faria a rotina parar para sempre sem ninguém saber.
 */
export function every(intervalMs: number, name: string, task: () => Promise<void>, firstDelayMs = 0, stuckAfterMs?: number): void {
  const stuckLimit = stuckAfterMs ?? Math.max(intervalMs * 5, 10 * MINUTE);
  let running = false;
  let startedAt = 0;
  let warned = false;
  const run = async () => {
    if (running) {
      if (!warned && Date.now() - startedAt >= stuckLimit) {
        warned = true;
        logger.error(`A rotina "${name}" está travada há ${Math.round((Date.now() - startedAt) / MINUTE)} min (ela não roda de novo até terminar).`);
      }
      return;
    }
    running = true;
    startedAt = Date.now();
    warned = false;
    try {
      await task();
    } catch (err) {
      logJobError(name)(err);
    } finally {
      running = false;
    }
  };
  const first = setTimeout(() => {
    timers.delete(first);
    void run();
  }, firstDelayMs).unref();
  timers.add(first);
  timers.add(setInterval(() => void run(), intervalMs).unref());
}

/** Para todas as rotinas (ao desligar o bot). */
export function stopJobs(): void {
  for (const timer of timers) clearTimeout(timer);
  timers.clear();
}

/**
 * Conectado de verdade: todas as conexões (shards) prontas. `client.isReady()` sozinho não basta: o
 * discord.js marca o estado geral como pronto no primeiro login e não volta atrás quando a conexão cai
 * (token trocado, intent desligada, queda de rede); só o estado de cada shard muda.
 */
function isConnectedToDiscord(client: Client): boolean {
  return client.isReady() && client.ws.shards.size > 0 && client.ws.shards.every((shard) => shard.status === Status.Ready);
}

/** Sinal de vida: só quando o bot está mesmo conectado ao Discord (processo vivo e desconectado não conta). */
export async function heartbeatTick(client: Client): Promise<void> {
  if (!isConnectedToDiscord(client)) return;
  await beat(env.DISCORD_CLIENT_ID, hasModule("loja") ? "kex" : "nyx");
}

export function startJobs(client: Client): void {
  // Sinal de vida (a central avisa quando um bot para de responder).
  every(MINUTE, "sinal de vida", () => heartbeatTick(client));
  if (hasModule("loja") && isCentral()) every(5 * MINUTE, "bots dos clientes", () => checkClientBots(client), 3 * MINUTE);
  if (hasModule("loja")) every(MINUTE, "pedidos", () => runOrderJobs(client));
  if (hasModule("loja")) every(30_000, "pagamentos automáticos", () => runAutomaticPaymentJobs(client), 15_000);
  if (hasModule("loja")) every(HOUR, "contas do Mercado Pago", runIntegrationMaintenance, 6 * MINUTE);
  // Central do Kernyx: licenças dos clientes a partir dos planos pagos na loja do Kernyx.
  if (hasModule("loja") && isCentral()) every(5 * MINUTE, "licenças dos clientes", async () => void (await syncAllTenantLicenses()), 2 * MINUTE);
  // Central do Kernyx: alertas do prazo de 72 horas das ativações de planos (24 h, 12 h, 3 h e atraso).
  if (hasModule("loja") && isCentral()) every(5 * MINUTE, "ativação dos planos", () => runActivationAlerts(client), 2 * MINUTE);
  if (hasModule("loja") && isCentral()) every(HOUR, "lojas dos clientes", () => checkClientStores(client), 10 * MINUTE);
  if (env.LICENSE_ENFORCED) every(HOUR, "aviso de licença", () => warnAboutLicense(client), 5 * MINUTE);
  if (hasModule("loja")) every(5 * MINUTE, "canais de carrinho", () => checkCartChannels(client), MINUTE);
  if (hasModule("loja")) every(5 * MINUTE, "canais de pedido", () => checkOrderChannels(client), 2 * MINUTE);
  if (hasModule("loja")) every(5 * MINUTE, "cargos com prazo", () => runRoleGrantJobs(client), 90_000);
  if (hasModule("loja")) every(15 * MINUTE, "carrinhos esquecidos", () => remindAbandonedCarts(client), 4 * MINUTE);
  if (hasModule("loja")) every(MINUTE, "promoções", async () => void (await endExpiredPromos()), 20_000);
  if (hasModule("loja")) every(30_000, "sorteios", () => endDueGiveaways(client), 25_000);
  if (hasModule("seguranca")) every(MINUTE, "verificação", () => reopenExpiredLock(client), 30_000);
  if (hasModule("seguranca")) every(HOUR, "cópia do servidor", () => dailyServerBackup(client), 5 * MINUTE);
  // Tickets são da loja: com dois bots (Kex e Nyx), só o da loja cuida deles.
  if (hasModule("loja")) every(15 * MINUTE, "tickets parados", () => checkInactiveTickets(client), 2 * MINUTE);
  if (hasModule("loja")) every(5 * MINUTE, "canais de tickets fechados", () => sweepClosedTicketChannels(client), 30_000);
  // Conversas de tickets guardadas para o painel: só 90 dias (dado pessoal de quem comprou).
  if (hasModule("loja")) every(6 * HOUR, "conversas de tickets antigas", async () => void (await purgeExpiredTranscripts()), 7 * MINUTE);
  if (env.BACKUP_ENABLED) every(HOUR, "backup", backupIfDue, 3 * MINUTE);
}
