import type { Db } from "../../database/client.js";
import { prisma } from "../../database/client.js";
import type { User } from "../../generated/prisma/client.js";
import { BusinessRuleError, ValidationError } from "../../lib/errors.js";
import { audit } from "../audit/audit.service.js";
import { AuditType } from "../audit/audit.types.js";

export interface DiscordUserRef {
  discordId: string;
  username: string;
}

/** Garante que o usuário existe no banco (cria ou atualiza o nome). */
export async function ensureUser(ref: DiscordUserRef, db: Db = prisma): Promise<User> {
  return db.user.upsert({
    where: { discordId: ref.discordId },
    create: { discordId: ref.discordId, username: ref.username },
    update: { username: ref.username },
  });
}

const BLOCKED_MESSAGE =
  "🚫 Sua conta está impedida de comprar nesta loja. Se acha que é um engano, fale com a equipe pelo /suporte.";

/** Lança erro se o cliente estiver bloqueado. */
export function assertNotBlocked(user: Pick<User, "blockedAt">): void {
  if (user.blockedAt) throw new BusinessRuleError(BLOCKED_MESSAGE);
}

/** Bloqueia o cliente: ele continua vendo a loja e abrindo tickets, mas não finaliza compras. */
export async function blockUser(ref: DiscordUserRef, reason: string | null, actorId: string): Promise<User> {
  if (ref.discordId === actorId) throw new ValidationError("Você não pode bloquear a si mesmo.");
  await ensureUser(ref);
  const user = await prisma.user.update({
    where: { discordId: ref.discordId },
    data: { blockedAt: new Date(), blockedReason: reason?.trim().slice(0, 300) || null, blockedBy: actorId },
  });
  await audit({
    type: AuditType.CustomerBlocked,
    actorId,
    targetType: "user",
    targetId: ref.discordId,
    summary: `Cliente ${ref.username} bloqueado${user.blockedReason ? `: ${user.blockedReason}` : "."}`,
  });
  return user;
}

export async function unblockUser(ref: DiscordUserRef, actorId: string): Promise<User> {
  await ensureUser(ref);
  const user = await prisma.user.update({
    where: { discordId: ref.discordId },
    data: { blockedAt: null, blockedReason: null, blockedBy: null },
  });
  await audit({
    type: AuditType.CustomerUnblocked,
    actorId,
    targetType: "user",
    targetId: ref.discordId,
    summary: `Cliente ${ref.username} desbloqueado.`,
  });
  return user;
}
