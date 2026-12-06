// Cargos vendidos (entrega "Cargo"): quem tem qual cargo e até quando.
// Comprar de novo soma os dias; o bot dá o cargo, lembra perto de vencer e tira no fim.
// Aqui fica só o banco; quem mexe no Discord é src/discord/role-grants.ts.
import { prisma, type Db, type Tx } from "../../database/client.js";
import type { RoleGrant } from "../../generated/prisma/client.js";

export type { RoleGrant };

const DAY_MS = 86_400_000;
/** O lembrete sai quando faltam estes dias (e pelo menos 1 dia depois da compra). */
const ROLE_REMINDER_DAYS = 3;

type GrantWithRefs = RoleGrant & { user: { discordId: string } };

/**
 * Pedido pago: cria ou estende o cargo de cada item "Cargo".
 * Dias são por unidade (2x "VIP 30 dias" = 60 dias). Sem prazo = para sempre.
 */
export async function grantRolesForOrder(tx: Tx, orderId: string, now: Date): Promise<void> {
  const order = await tx.order.findUniqueOrThrow({
    where: { id: orderId },
    select: { userId: true, items: { where: { deliveryType: "ROLE" } } },
  });
  for (const item of order.items) {
    if (!item.deliveryRoleId) continue;
    const addMs = item.roleDays === null ? null : item.roleDays * item.quantity * DAY_MS;
    const current = await tx.roleGrant.findUnique({ where: { userId_roleId: { userId: order.userId, roleId: item.deliveryRoleId } } });
    const active = current && !current.removedAt;

    let expiresAt: Date | null;
    if (addMs === null || (active && current.expiresAt === null)) expiresAt = null; // para sempre continua para sempre
    else {
      const base = active && current.expiresAt && current.expiresAt > now ? current.expiresAt : now;
      expiresAt = new Date(base.getTime() + addMs);
    }

    await tx.roleGrant.upsert({
      where: { userId_roleId: { userId: order.userId, roleId: item.deliveryRoleId } },
      create: { userId: order.userId, roleId: item.deliveryRoleId, productId: item.productId, expiresAt, renewedAt: now },
      update: {
        productId: item.productId,
        expiresAt,
        renewedAt: now,
        remindedAt: null,
        removedAt: null,
        // Se já estava ativo, o cargo continua no membro; senão o bot dá de novo.
        appliedAt: active ? current.appliedAt : null,
      },
    });
  }
}

/** Reembolso: tira os dias que o pedido tinha dado (e o cargo "para sempre" vence agora). */
export async function revokeRolesForOrder(tx: Tx, orderId: string, now: Date): Promise<void> {
  const order = await tx.order.findUniqueOrThrow({
    where: { id: orderId },
    select: { userId: true, items: { where: { deliveryType: "ROLE" } } },
  });
  for (const item of order.items) {
    if (!item.deliveryRoleId) continue;
    const grant = await tx.roleGrant.findUnique({ where: { userId_roleId: { userId: order.userId, roleId: item.deliveryRoleId } } });
    if (!grant || grant.removedAt) continue;
    const expiresAt =
      item.roleDays === null || grant.expiresAt === null
        ? now
        : new Date(Math.max(now.getTime(), grant.expiresAt.getTime() - item.roleDays * item.quantity * DAY_MS));
    await tx.roleGrant.update({ where: { id: grant.id }, data: { expiresAt } });
  }
}

/** Até quando vale cada cargo do cliente (para mostrar na entrega). */
export async function roleExpirations(db: Db, userId: string, roleIds: string[]): Promise<Map<string, Date | null>> {
  if (roleIds.length === 0) return new Map();
  const grants = await db.roleGrant.findMany({ where: { userId, roleId: { in: roleIds }, removedAt: null } });
  return new Map(grants.map((g) => [g.roleId, g.expiresAt]));
}

// ---------------------------------------------------------------------
// Tarefas (rodam a cada 5 minutos)
// ---------------------------------------------------------------------

/** Cargos que o bot ainda não conseguiu dar (e que não venceram). */
export function listPendingGrants(now = new Date()): Promise<GrantWithRefs[]> {
  return prisma.roleGrant.findMany({
    where: { appliedAt: null, removedAt: null, OR: [{ expiresAt: null }, { expiresAt: { gt: now } }] },
    include: { user: { select: { discordId: true } } },
    take: 50,
  });
}

/** Cargos já dados e ainda válidos (para conferir quem saiu e voltou ao servidor). */
export function listActiveAppliedGrants(now = new Date(), take = 100, skip = 0): Promise<GrantWithRefs[]> {
  return prisma.roleGrant.findMany({
    where: { appliedAt: { not: null }, removedAt: null, OR: [{ expiresAt: null }, { expiresAt: { gt: now } }] },
    include: { user: { select: { discordId: true } } },
    orderBy: { id: "asc" },
    take,
    skip,
  });
}

export async function markGrantApplied(id: string): Promise<void> {
  await prisma.roleGrant.update({ where: { id }, data: { appliedAt: new Date() } });
}

/** Cargos perto de vencer, ainda sem lembrete. Marca o lembrete (uma vez por renovação). */
export async function takeGrantsNeedingReminder(now = new Date()): Promise<GrantWithRefs[]> {
  const candidates = await prisma.roleGrant.findMany({
    where: {
      removedAt: null,
      remindedAt: null,
      appliedAt: { not: null },
      expiresAt: { gt: now, lte: new Date(now.getTime() + ROLE_REMINDER_DAYS * DAY_MS) },
      renewedAt: { lte: new Date(now.getTime() - DAY_MS) },
    },
    include: { user: { select: { discordId: true } } },
    take: 50,
  });
  const taken: GrantWithRefs[] = [];
  for (const grant of candidates) {
    const { count } = await prisma.roleGrant.updateMany({ where: { id: grant.id, remindedAt: null }, data: { remindedAt: now } });
    if (count === 1) taken.push(grant);
  }
  return taken;
}

/** Cargos vencidos que ainda não foram tirados. */
export function listExpiredGrants(now = new Date()): Promise<GrantWithRefs[]> {
  return prisma.roleGrant.findMany({
    where: { removedAt: null, expiresAt: { lte: now } },
    include: { user: { select: { discordId: true } } },
    take: 50,
  });
}

/** Marca como tirado. Retorna false se outra tarefa já tinha tirado. */
export async function markGrantRemoved(id: string): Promise<boolean> {
  const { count } = await prisma.roleGrant.updateMany({ where: { id, removedAt: null }, data: { removedAt: new Date() } });
  return count === 1;
}

/** Cargos com prazo de um cliente (painel web), do mais recente para o mais antigo. */
export function listRoleGrantsForUser(userId: string, db: Db = prisma) {
  return db.roleGrant.findMany({ where: { userId }, orderBy: { renewedAt: "desc" }, take: 50 });
}
