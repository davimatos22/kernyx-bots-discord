// Central do Kernyx: suspender e reativar a loja de um cliente (por uso indevido, sempre com motivo),
// usado pelos botões da ficha da loja e pela fila do painel. Grava a licença na loja na hora e avisa o dono.
import type { Client } from "discord.js";
import { NotFoundError } from "../../lib/errors.js";
import { logger } from "../../lib/logger.js";
import { applyTenantLicense } from "../../modules/licenses/license-sync.service.js";
import { findTenant, type Tenant } from "../../modules/tenants/tenant-registry.js";
import { reinstateTenant, suspendTenant } from "../../modules/tenants/tenant-suspension.js";
import { sendDm } from "../notify.js";
import { storeReinstatedDm, storeSuspendedDm } from "../ui/stores.ui.js";

export function tenantOrFail(tenantId: string): Tenant {
  const tenant = findTenant(tenantId);
  if (!tenant || tenant.id === "kernyx") throw new NotFoundError("Loja não encontrada.");
  return tenant;
}

/** Grava a licença na loja do cliente agora (senão, a central grava na próxima volta, em até 5 minutos). */
async function applyNow(tenant: Tenant): Promise<boolean> {
  try {
    await applyTenantLicense(tenant);
    return true;
  } catch (err) {
    logger.warn({ err, tenant: tenant.id }, "Não consegui gravar a licença na loja do cliente agora.");
    return false;
  }
}

/** Suspende e avisa o dono no privado. Devolve o texto para a equipe. */
export async function suspendStore(client: Client, tenantId: string, reason: string, actorId: string): Promise<string> {
  const tenant = tenantOrFail(tenantId);
  const suspension = await suspendTenant(tenant, reason, actorId);
  const applied = await applyNow(tenant);
  const warned = tenant.ownerDiscordId ? await sendDm(client, tenant.ownerDiscordId, storeSuspendedDm(tenant.name, suspension.reason)) : false;
  return (
    `Loja suspensa. ${applied ? "Ela para de aceitar pedidos novos em até um minuto." : "A central grava na loja em até 5 minutos."} ` +
    (warned ? "O dono foi avisado no privado." : "⚠️ Não consegui avisar o dono no privado: avise por ticket.")
  );
}

/** Tira a suspensão e avisa o dono no privado. Devolve o texto para a equipe. */
export async function reinstateStore(client: Client, tenantId: string, actorId: string): Promise<string> {
  const tenant = tenantOrFail(tenantId);
  await reinstateTenant(tenant, actorId);
  const applied = await applyNow(tenant);
  const warned = tenant.ownerDiscordId ? await sendDm(client, tenant.ownerDiscordId, storeReinstatedDm(tenant.name)) : false;
  return (
    `Loja reativada. ${applied ? "Ela volta a aceitar pedidos em até um minuto." : "A central grava na loja em até 5 minutos."} ` +
    (warned ? "O dono foi avisado no privado." : "⚠️ Não consegui avisar o dono no privado.")
  );
}
