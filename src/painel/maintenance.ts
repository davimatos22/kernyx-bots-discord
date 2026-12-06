// Limpeza da fila feita também pelo painel: se o bot de uma loja ficar parado (loja pausada ou removida),
// os comandos vencidos não ficam esperando para sempre e o conteúdo sensível deles (chaves, arquivo, foto,
// chave PIX) some do mesmo jeito que o bot faria.
import { Prisma } from "../generated/prisma/client.js";
import { logger } from "../lib/logger.js";
import { expireCommands } from "../modules/dashboard-commands/command.service.js";
import { listTenants } from "../modules/tenants/tenant-registry.js";
import { tenantStoreDb } from "./stores.js";

export async function expireAllStoreCommands(now = new Date()): Promise<void> {
  for (const tenant of listTenants()) {
    try {
      await expireCommands(tenantStoreDb(tenant), now);
    } catch (err) {
      // Loja ainda sem a tabela da fila (migração não aplicada): nada a limpar.
      if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2021") continue;
      logger.warn({ err, tenant: tenant.id }, "Não consegui limpar a fila do painel de uma loja.");
    }
  }
}
