// Central do Kernyx: suspensão da loja de um cliente por uso indevido (golpe, produto proibido,
// cobrança sem entrega...). Fica no banco da central (configuração "suspension:<loja>") e vai para a
// loja do cliente junto com a licença: a loja para de aceitar pedidos novos, os pedidos já feitos
// continuam (quem já pagou recebe) e a Nyx mantém só a verificação.
// Nunca acontece sozinho: só uma pessoa da equipe do Kernyx suspende ou reativa, sempre com motivo.
import { prisma } from "../../database/client.js";
import { BusinessRuleError, ValidationError } from "../../lib/errors.js";
import { audit } from "../audit/audit.service.js";
import { AuditType } from "../audit/audit.types.js";
import type { Tenant } from "./tenant-registry.js";

export interface TenantSuspension {
  reason: string;
  at: Date;
  /** Discord ID de quem suspendeu. */
  by: string;
}

const PREFIX = "suspension:";
export const SUSPENSION_REASON_MIN = 5;
export const SUSPENSION_REASON_MAX = 300;

function parse(value: unknown): TenantSuspension | null {
  const v = value as { reason?: unknown; at?: unknown; by?: unknown } | null;
  if (typeof v?.reason !== "string" || typeof v.at !== "string") return null;
  const at = new Date(v.at);
  if (Number.isNaN(at.getTime())) return null;
  return { reason: v.reason, at, by: typeof v.by === "string" ? v.by : "" };
}

export async function getTenantSuspension(tenantId: string): Promise<TenantSuspension | null> {
  const row = await prisma.setting.findUnique({ where: { key: `${PREFIX}${tenantId}` } });
  return row ? parse(row.value) : null;
}

/** Todas as lojas suspensas (para a lista de clientes). */
export async function listTenantSuspensions(): Promise<Map<string, TenantSuspension>> {
  const rows = await prisma.setting.findMany({ where: { key: { startsWith: PREFIX } } });
  const result = new Map<string, TenantSuspension>();
  for (const row of rows) {
    const suspension = parse(row.value);
    if (suspension) result.set(row.key.slice(PREFIX.length), suspension);
  }
  return result;
}

/** Suspende a loja. O motivo aparece para o dono e para a equipe da loja: sem dados pessoais de terceiros. */
export async function suspendTenant(tenant: Pick<Tenant, "id" | "name">, rawReason: string, actorId: string): Promise<TenantSuspension> {
  if (tenant.id === "kernyx") throw new BusinessRuleError("A loja do próprio Kernyx não pode ser suspensa.");
  const reason = rawReason.trim().replace(/\s+/g, " ");
  if (reason.length < SUSPENSION_REASON_MIN || reason.length > SUSPENSION_REASON_MAX) {
    throw new ValidationError(`Escreva o motivo com ${SUSPENSION_REASON_MIN} a ${SUSPENSION_REASON_MAX} caracteres.`);
  }
  if (await getTenantSuspension(tenant.id)) throw new BusinessRuleError("Esta loja já está suspensa.");

  const suspension: TenantSuspension = { reason, at: new Date(), by: actorId };
  const value = { reason, at: suspension.at.toISOString(), by: actorId };
  await prisma.setting.upsert({
    where: { key: `${PREFIX}${tenant.id}` },
    create: { key: `${PREFIX}${tenant.id}`, value, updatedBy: actorId },
    update: { value, updatedBy: actorId },
  });
  await audit({
    type: AuditType.StoreSuspended,
    actorId,
    targetType: "tenant",
    targetId: tenant.id,
    summary: `Loja ${tenant.name} (${tenant.id}) suspensa. Motivo: ${reason}`,
  });
  return suspension;
}

/** Tira a suspensão (a loja volta a aceitar pedidos em até um minuto). O histórico fica no registro. */
export async function reinstateTenant(tenant: Pick<Tenant, "id" | "name">, actorId: string): Promise<TenantSuspension> {
  const current = await getTenantSuspension(tenant.id);
  if (!current) throw new BusinessRuleError("Esta loja não está suspensa.");
  await prisma.setting.delete({ where: { key: `${PREFIX}${tenant.id}` } });
  await audit({
    type: AuditType.StoreReinstated,
    actorId,
    targetType: "tenant",
    targetId: tenant.id,
    summary: `Loja ${tenant.name} (${tenant.id}) reativada. Estava suspensa desde ${current.at.toISOString()} (motivo: ${current.reason}).`,
  });
  return current;
}
