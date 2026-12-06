// Quem é da equipe de uma loja: a mesma regra de isAdmin/isStaff (src/discord/permissions.ts), mas a
// partir de dados puros (o painel web lê pela API do Discord; o bot, do próprio servidor).
//  - admin: dono do servidor, cargo com Administrador ou o cargo de admin configurado;
//  - equipe: o cargo de suporte configurado;
//  - null: não é da equipe.

export type StaffLevel = "admin" | "staff";

const ADMINISTRATOR = 1n << 3n;

interface StaffAccessInput {
  userId: string;
  guildId: string;
  ownerId: string;
  /** Cargos do membro (sem o @everyone). */
  memberRoleIds: readonly string[];
  /** Cargos do servidor com as permissões (o @everyone tem o id do servidor). */
  roles: readonly { id: string; permissions: string | bigint }[];
  adminRoleId: string | null;
  supportRoleId: string | null;
}

export function computeStaffAccess(input: StaffAccessInput): StaffLevel | null {
  if (input.userId === input.ownerId) return "admin";
  const held = new Set([...input.memberRoleIds, input.guildId]);
  let permissions = 0n;
  for (const role of input.roles) {
    if (held.has(role.id)) permissions |= BigInt(role.permissions);
  }
  if ((permissions & ADMINISTRATOR) === ADMINISTRATOR) return "admin";
  if (input.adminRoleId && input.memberRoleIds.includes(input.adminRoleId)) return "admin";
  if (input.supportRoleId && input.memberRoleIds.includes(input.supportRoleId)) return "staff";
  return null;
}

/** O nível alcança o pedido? (admin pode tudo o que a equipe pode). */
export function levelAllows(level: StaffLevel | null, needed: StaffLevel): boolean {
  return level === "admin" || (level === "staff" && needed === "staff");
}
