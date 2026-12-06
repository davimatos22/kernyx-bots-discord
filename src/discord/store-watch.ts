// Central do Kernyx: confere as lojas dos clientes a cada hora e avisa a equipe quando aparece um
// sinal de uso indevido (produto com cara de proibido, "Já paguei" não confirmados, pedidos pagos sem
// entrega, muitos reembolsos, troca frequente da chave PIX, notas baixas). Só avisa: nunca suspende.
import type { Client } from "discord.js";
import { logger } from "../lib/logger.js";
import {
  buildStoreReport,
  nextAlertState,
  readStoreAlertState,
  signalsToAlert,
  storeSignals,
  writeStoreAlertState,
} from "../modules/tenants/store-report.js";
import { listTenants, tenantDb } from "../modules/tenants/tenant-registry.js";
import { sendToStaffChannel } from "./notify.js";
import { storeAlertView } from "./ui/stores.ui.js";

export async function checkClientStores(client: Client, now = new Date()): Promise<void> {
  for (const tenant of listTenants()) {
    if (tenant.id === "kernyx" || !tenant.active || !tenant.modules.includes("loja")) continue;
    try {
      const signals = storeSignals(await buildStoreReport(tenantDb(tenant), now));
      const previous = await readStoreAlertState(tenant.id);
      const fresh = signalsToAlert(signals, previous, now);
      if (fresh.length > 0) {
        const sent = await sendToStaffChannel(client, storeAlertView(tenant, fresh), { ping: true });
        // Sem canal da equipe, tenta de novo na próxima hora (não marca como avisado).
        if (!sent) continue;
      }
      await writeStoreAlertState(tenant.id, nextAlertState(signals, previous, fresh, now));
    } catch (err) {
      logger.warn({ err, tenant: tenant.id }, "Não consegui conferir a loja do cliente.");
    }
  }
}
