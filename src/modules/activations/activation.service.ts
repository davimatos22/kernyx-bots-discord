// Ativação dos planos vendidos na loja oficial do Kernyx (a "central").
//
// Política: o plano é disponibilizado em até 72 horas corridas, contadas da confirmação do
// pagamento (paid_at), não da criação do pedido. O cargo do plano (a licença) continua sendo
// entregue na hora; o que leva tempo é a equipe criar o bot do cliente e colocá-lo no servidor.
//
// Etapas: Aguardando preparação → Em processamento → Pronto para entrega → Ativado.
// "Atrasado" não é gravado: é calculado (prazo vencido sem ativação). Nada é marcado como
// ativado sozinho, e o prazo vencido não cancela nem tira direito de ninguém.
//
// Só vale na central (TENANT_ID=kernyx) e só para produtos cujo cargo é um cargo de licença
// (/config licencas). As lojas dos clientes do Kernyx não usam nada disto.
import { PLAN_ACTIVATION_ALERT_HOURS, PLAN_ACTIVATION_HOURS } from "../../config/constants.js";
import { isCentral } from "../../config/env.js";
import { prisma, type Tx } from "../../database/client.js";
import type { ActivationStatus, DeliveryType, PlanActivation, Prisma } from "../../generated/prisma/client.js";
import { BusinessRuleError, NotFoundError, PermissionError, ValidationError } from "../../lib/errors.js";
import { audit } from "../audit/audit.service.js";
import { AuditType } from "../audit/audit.types.js";
import type { Settings } from "../settings/settings.definitions.js";
import { getSettings } from "../settings/settings.service.js";

const HOUR_MS = 3_600_000;

const OPEN_ACTIVATION_STATUSES: readonly ActivationStatus[] = ["WAITING", "IN_PROGRESS", "READY"];

export const ACTIVATION_STATUS_LABELS: Record<ActivationStatus, string> = {
  WAITING: "🕓 Aguardando preparação",
  IN_PROGRESS: "🛠️ Em processamento",
  READY: "📬 Pronto para entrega",
  ACTIVATED: "✅ Ativado",
  CANCELLED: "🚫 Cancelada",
};
const LATE_LABEL = "⏰ Atrasado";

/** Etapas que a equipe escolhe (Cancelada só acontece pelo reembolso). */
export type ActivationStage = Exclude<ActivationStatus, "CANCELLED">;
export const ACTIVATION_STAGES: readonly ActivationStage[] = ["WAITING", "IN_PROGRESS", "READY", "ACTIVATED"];

export function isActivationStage(value: string): value is ActivationStage {
  return (ACTIVATION_STAGES as readonly string[]).includes(value);
}

/** Prazo final: 72 horas corridas depois do início (conta em milissegundos, sem depender de fuso). */
export function activationDueAt(startsAt: Date): Date {
  return new Date(startsAt.getTime() + PLAN_ACTIVATION_HOURS * HOUR_MS);
}

export function isActivationOpen(activation: Pick<PlanActivation, "status">): boolean {
  return OPEN_ACTIVATION_STATUSES.includes(activation.status);
}

/** Prazo vencido e ainda não ativado. */
export function isActivationLate(activation: Pick<PlanActivation, "status" | "dueAt">, now = new Date()): boolean {
  return isActivationOpen(activation) && now.getTime() >= activation.dueAt.getTime();
}

/** Situação para mostrar: a etapa, ou "Atrasado" quando o prazo venceu sem ativação. */
export function activationLabel(activation: Pick<PlanActivation, "status" | "dueAt">, now = new Date()): string {
  return isActivationLate(activation, now)
    ? `${LATE_LABEL} · ${ACTIVATION_STATUS_LABELS[activation.status]}`
    : ACTIVATION_STATUS_LABELS[activation.status];
}

// ---------------------------------------------------------------------
// Quais produtos são planos
// ---------------------------------------------------------------------

/** Cargos dos planos do Kernyx: os mesmos que valem como licença (/config licencas). */
function planRoleIds(settings: Pick<Settings, "licenseRoleIds">): Set<string> {
  return new Set([...settings.licenseRoleIds.kex, ...settings.licenseRoleIds.nyx]);
}

export function isPlanProduct(
  product: { deliveryType: DeliveryType; deliveryRoleId: string | null },
  settings: Pick<Settings, "licenseRoleIds">,
  central = isCentral(),
): boolean {
  return central && product.deliveryType === "ROLE" && product.deliveryRoleId !== null && planRoleIds(settings).has(product.deliveryRoleId);
}

/** Dos produtos informados, quais são planos da loja oficial. */
export async function planProductIds(productIds: string[], central = isCentral()): Promise<Set<string>> {
  if (!central || productIds.length === 0) return new Set();
  const settings = await getSettings();
  const products = await prisma.product.findMany({
    where: { id: { in: [...new Set(productIds)] } },
    select: { id: true, deliveryType: true, deliveryRoleId: true },
  });
  return new Set(products.filter((p) => isPlanProduct(p, settings, central)).map((p) => p.id));
}

// ---------------------------------------------------------------------
// Criação e cancelamento (dentro das transações do pedido)
// ---------------------------------------------------------------------

/**
 * Abre a ativação de um pedido que acabou de ser pago, na mesma transação da confirmação.
 * Chamada depois de a entrega ser copiada para o pedido (o cargo do item já está gravado).
 * Retorna true se abriu agora.
 */
export async function createActivationForOrder(tx: Tx, orderId: string, paidAt: Date, central = isCentral()): Promise<boolean> {
  if (!central) return false;
  const settings = await getSettings();
  const roles = planRoleIds(settings);
  if (roles.size === 0) return false;
  const items = await tx.orderItem.findMany({ where: { orderId }, select: { deliveryType: true, deliveryRoleId: true } });
  if (!items.some((i) => i.deliveryType === "ROLE" && i.deliveryRoleId !== null && roles.has(i.deliveryRoleId))) return false;
  if (await tx.planActivation.findUnique({ where: { orderId }, select: { id: true } })) return false;

  const dueAt = activationDueAt(paidAt);
  // Renovação: o servidor da última ativação do mesmo cliente já vem preenchido (ele pode trocar).
  const order = await tx.order.findUnique({ where: { id: orderId }, select: { userId: true } });
  const previous = order
    ? await tx.planActivation.findFirst({
        where: { order: { userId: order.userId }, guildId: { not: null } },
        orderBy: { createdAt: "desc" },
        select: { guildId: true },
      })
    : null;
  await tx.planActivation.create({ data: { orderId, startsAt: paidAt, dueAt, guildId: previous?.guildId ?? null } });
  await tx.auditLog.create({
    data: {
      type: AuditType.ActivationCreated,
      actorId: "system",
      targetType: "order",
      targetId: orderId,
      data: {
        summary:
          `Ativação do plano aberta: prazo de ${PLAN_ACTIVATION_HOURS} horas, até ${dueAt.toISOString()}.` +
          (previous?.guildId ? ` Servidor da ativação anterior: ${previous.guildId}.` : ""),
        startsAt: paidAt.toISOString(),
        dueAt: dueAt.toISOString(),
      },
    },
  });
  return true;
}

/** Reembolso: a ativação que ainda não aconteceu é cancelada (a que já aconteceu fica no histórico). */
export async function cancelActivationForOrder(tx: Tx, orderId: string, now: Date): Promise<void> {
  await tx.planActivation.updateMany({
    where: { orderId, status: { in: [...OPEN_ACTIVATION_STATUSES] } },
    data: { status: "CANCELLED", cancelledAt: now },
  });
}

// ---------------------------------------------------------------------
// Consulta
// ---------------------------------------------------------------------

const withOrder = {
  order: {
    select: {
      id: true,
      code: true,
      totalCents: true,
      paidAt: true,
      user: { select: { discordId: true, username: true } },
      items: { select: { productName: true, quantity: true }, orderBy: { createdAt: "asc" } },
    },
  },
} as const satisfies Prisma.PlanActivationInclude;

export type ActivationWithOrder = Prisma.PlanActivationGetPayload<{ include: typeof withOrder }>;

export function getActivationForOrder(orderId: string): Promise<PlanActivation | null> {
  return prisma.planActivation.findUnique({ where: { orderId } });
}

export async function getActivationWithOrder(orderId: string): Promise<ActivationWithOrder> {
  const activation = await prisma.planActivation.findUnique({ where: { orderId }, include: withOrder });
  if (!activation) throw new NotFoundError("Este pedido não tem ativação de plano.");
  return activation;
}

/** Ativações em aberto, as de prazo mais curto (e as atrasadas) primeiro. */
export function listOpenActivations(limit = 25): Promise<ActivationWithOrder[]> {
  return prisma.planActivation.findMany({
    where: { status: { in: [...OPEN_ACTIVATION_STATUSES] } },
    include: withOrder,
    orderBy: { dueAt: "asc" },
    take: limit,
  });
}

export async function activationCounts(now = new Date()): Promise<{ open: number; late: number }> {
  const where = { status: { in: [...OPEN_ACTIVATION_STATUSES] } };
  const [open, late] = await Promise.all([
    prisma.planActivation.count({ where }),
    prisma.planActivation.count({ where: { ...where, dueAt: { lte: now } } }),
  ]);
  return { open, late };
}

export interface ActivationHistoryEntry {
  at: Date;
  actorId: string | null;
  summary: string;
}

/** Histórico das mudanças (do registro de auditoria), do mais antigo ao mais novo. */
export async function activationHistory(orderId: string, limit = 15): Promise<ActivationHistoryEntry[]> {
  const rows = await prisma.auditLog.findMany({
    where: { targetType: "order", targetId: orderId, type: { startsWith: "activation." } },
    orderBy: { createdAt: "desc" },
    take: limit,
  });
  return rows.reverse().map((row) => ({
    at: row.createdAt,
    actorId: row.actorId,
    summary: String((row.data as { summary?: unknown } | null)?.summary ?? row.type),
  }));
}

/** Pedido do plano do cliente com ativação em aberto (a mais recente), para ligar o ticket de ativação. */
export async function latestOpenActivationOrderId(discordId: string): Promise<string | null> {
  const activation = await prisma.planActivation.findFirst({
    where: { status: { in: [...OPEN_ACTIVATION_STATUSES] }, order: { user: { discordId } } },
    orderBy: { createdAt: "desc" },
    select: { orderId: true },
  });
  return activation?.orderId ?? null;
}

/** Pedido com ativação ainda não concluída (o pedido de avaliação espera a ativação). */
export async function hasOpenActivation(orderId: string): Promise<boolean> {
  const activation = await prisma.planActivation.findUnique({ where: { orderId }, select: { status: true } });
  return activation !== null && isActivationOpen(activation);
}

// ---------------------------------------------------------------------
// Mudanças pela equipe
// ---------------------------------------------------------------------

/** A equipe muda a etapa. Nunca acontece sozinho. */
export async function setActivationStage(
  orderId: string,
  stage: ActivationStage,
  actorId: string,
): Promise<{ activation: ActivationWithOrder; previous: ActivationStatus }> {
  const current = await getActivationWithOrder(orderId);
  if (current.status === "CANCELLED") throw new BusinessRuleError("Esta ativação foi cancelada: o pedido foi reembolsado.");
  if (current.status === stage) throw new BusinessRuleError(`A ativação já está em "${ACTIVATION_STATUS_LABELS[stage]}".`);

  const now = new Date();
  const data: Prisma.PlanActivationUpdateManyMutationInput = { status: stage, handledBy: actorId };
  if (stage === "IN_PROGRESS" && !current.startedAt) data.startedAt = now;
  if (stage === "READY" && !current.readyAt) data.readyAt = now;
  if (stage === "ACTIVATED") data.activatedAt = now;
  if (current.status === "ACTIVATED") data.activatedAt = null; // reaberta por engano

  // Só muda se ninguém mexeu nela desde a leitura (dois cliques ao mesmo tempo).
  const { count } = await prisma.planActivation.updateMany({ where: { orderId, status: current.status }, data });
  if (count === 0) throw new BusinessRuleError("A ativação mudou enquanto você clicava. Abra de novo para ver a situação atual.");

  await audit({
    type: AuditType.ActivationUpdated,
    actorId,
    targetType: "order",
    targetId: orderId,
    summary: `Ativação do pedido ${current.order.code}: ${ACTIVATION_STATUS_LABELS[current.status]} → ${ACTIVATION_STATUS_LABELS[stage]}.`,
    data: { from: current.status, to: stage, late: isActivationLate(current, now) },
  });
  return { activation: await getActivationWithOrder(orderId), previous: current.status };
}

export const MAX_ACTIVATION_NOTE = 300;

/** Observação interna da equipe (sem dados sensíveis). Vazio apaga. */
export async function setActivationNote(orderId: string, note: string, actorId: string): Promise<ActivationWithOrder> {
  const value = note.trim();
  if (value.length > MAX_ACTIVATION_NOTE) throw new ValidationError(`A observação pode ter no máximo ${MAX_ACTIVATION_NOTE} caracteres.`);
  const current = await getActivationWithOrder(orderId);
  await prisma.planActivation.update({ where: { orderId }, data: { note: value || null, handledBy: actorId } });
  await audit({
    type: AuditType.ActivationNoteChanged,
    actorId,
    targetType: "order",
    targetId: orderId,
    summary: value ? `Observação da ativação do pedido ${current.order.code}: ${value}` : `Observação da ativação do pedido ${current.order.code} apagada.`,
  });
  return getActivationWithOrder(orderId);
}

// ---------------------------------------------------------------------
// Servidor do cliente (informado pelo próprio cliente)
// ---------------------------------------------------------------------

const GUILD_ID_PATTERN = /^\d{17,20}$/;

/**
 * O cliente diz em qual servidor o bot vai ficar. Só o dono do pedido e só com a ativação em aberto
 * (depois de ativado, a troca de servidor é combinada com a equipe). `changed` é false quando o ID é o mesmo.
 */
export async function setActivationGuild(
  orderId: string,
  rawGuildId: string,
  customerDiscordId: string,
  officialGuildId?: string,
): Promise<{ activation: ActivationWithOrder; changed: boolean; previous: string | null }> {
  const guildId = rawGuildId.trim();
  if (!GUILD_ID_PATTERN.test(guildId)) {
    throw new ValidationError("Esse não parece um ID de servidor: são de 17 a 20 números. Veja como copiar no texto do formulário.");
  }
  if (guildId === officialGuildId) {
    throw new ValidationError("Esse é o ID do servidor do Kernyx. Copie o ID do **seu** servidor, onde o bot vai ficar.");
  }
  const current = await getActivationWithOrder(orderId);
  if (current.order.user.discordId !== customerDiscordId) throw new PermissionError("🔒 Este pedido não é seu.");
  if (current.status === "CANCELLED") throw new BusinessRuleError("Esta ativação foi cancelada: o pedido foi reembolsado.");
  if (current.status === "ACTIVATED") {
    throw new BusinessRuleError("Seu plano já foi ativado. Para mudar o bot de servidor, fale com a equipe pelo ticket.");
  }
  if (current.guildId === guildId && current.guildInformedAt) return { activation: current, changed: false, previous: current.guildId };

  // Só grava se a ativação continua em aberto (a equipe pode ter mudado a etapa enquanto o cliente digitava).
  const { count } = await prisma.planActivation.updateMany({
    where: { orderId, status: { in: [...OPEN_ACTIVATION_STATUSES] } },
    data: { guildId, guildInformedAt: new Date() },
  });
  if (count === 0) throw new BusinessRuleError("A ativação mudou enquanto você digitava. Abra o pedido de novo para ver a situação.");
  await audit({
    type: AuditType.ActivationGuildInformed,
    actorId: customerDiscordId,
    targetType: "order",
    targetId: orderId,
    summary:
      current.guildId && current.guildId !== guildId
        ? `Cliente trocou o servidor da ativação do pedido ${current.order.code}: ${current.guildId} → ${guildId}.`
        : `Cliente informou o servidor da ativação do pedido ${current.order.code}: ${guildId}.`,
    data: { guildId, previous: current.guildId },
  });
  return { activation: await getActivationWithOrder(orderId), changed: true, previous: current.guildId };
}

// ---------------------------------------------------------------------
// Avisos (a tarefa automática roda a cada 5 minutos)
// ---------------------------------------------------------------------

export type ActivationAlertKey = "24h" | "12h" | "3h" | "atraso";
const THRESHOLDS = PLAN_ACTIVATION_ALERT_HOURS.map((hours) => ({ key: `${hours}h` as ActivationAlertKey, hours }));

/**
 * Qual aviso mandar agora: o mais urgente que ainda não saiu. Se o bot ficou desligado e
 * passou mais de um limite, manda só o mais urgente e marca os outros como enviados.
 */
export function pendingActivationAlert(
  activation: Pick<PlanActivation, "status" | "dueAt" | "alertsSent">,
  now = new Date(),
): { key: ActivationAlertKey; mark: ActivationAlertKey[] } | null {
  if (!isActivationOpen(activation)) return null;
  const sent = new Set(activation.alertsSent);
  const left = activation.dueAt.getTime() - now.getTime();
  const crossed: ActivationAlertKey[] = THRESHOLDS.filter((t) => left <= t.hours * HOUR_MS).map((t) => t.key);
  if (left <= 0) crossed.push("atraso");
  const unsent = crossed.filter((key) => !sent.has(key));
  if (unsent.length === 0) return null;
  return { key: unsent[unsent.length - 1]!, mark: unsent };
}

/** Avisos que precisam sair agora. Cada um é marcado como enviado (uma vez por ativação). */
export async function takeActivationAlerts(now = new Date()): Promise<{ activation: ActivationWithOrder; key: ActivationAlertKey }[]> {
  const limit = Math.max(...PLAN_ACTIVATION_ALERT_HOURS) * HOUR_MS;
  const candidates = await prisma.planActivation.findMany({
    where: { status: { in: [...OPEN_ACTIVATION_STATUSES] }, dueAt: { lte: new Date(now.getTime() + limit) } },
    include: withOrder,
    orderBy: { dueAt: "asc" },
    take: 50,
  });
  const taken: { activation: ActivationWithOrder; key: ActivationAlertKey }[] = [];
  for (const activation of candidates) {
    const alert = pendingActivationAlert(activation, now);
    if (!alert) continue;
    // Só marca se ninguém mudou a ativação desde a leitura; se mudou, tenta na próxima rodada.
    const { count } = await prisma.planActivation.updateMany({
      where: { id: activation.id, updatedAt: activation.updatedAt },
      data: { alertsSent: { set: [...activation.alertsSent, ...alert.mark] } },
    });
    if (count === 0) continue;
    if (alert.key === "atraso") {
      await audit({
        type: AuditType.ActivationLate,
        actorId: "system",
        targetType: "order",
        targetId: activation.orderId,
        summary: `Ativação do pedido ${activation.order.code} passou do prazo de ${PLAN_ACTIVATION_HOURS} horas sem ser concluída.`,
      });
    }
    taken.push({ activation, key: alert.key });
  }
  return taken;
}

/** Aviso de início (cliente e equipe), uma vez por ativação. true se é para mandar agora. */
export async function takeStartNotice(orderId: string): Promise<boolean> {
  const activation = await prisma.planActivation.findUnique({ where: { orderId }, select: { id: true, alertsSent: true, updatedAt: true, status: true } });
  if (!activation || activation.status === "CANCELLED" || activation.alertsSent.includes("inicio")) return false;
  const { count } = await prisma.planActivation.updateMany({
    where: { id: activation.id, updatedAt: activation.updatedAt },
    data: { alertsSent: { set: [...activation.alertsSent, "inicio"] } },
  });
  return count > 0;
}
