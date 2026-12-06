// Cópias de segurança do servidor (cargos, canais e quem tinha cada cargo).
import { type Db, prisma } from "../../database/client.js";
import type { Prisma } from "../../generated/prisma/client.js";

export interface RoleSnapshot {
  id: string;
  name: string;
  color: number;
  hoist: boolean;
  mentionable: boolean;
  /** Permissões como texto (bigint não cabe em JSON). */
  permissions: string;
  position: number;
}

interface OverwriteSnapshot {
  id: string;
  /** 0 = cargo, 1 = membro. */
  type: number;
  allow: string;
  deny: string;
}

export interface ChannelSnapshot {
  id: string;
  name: string;
  type: number;
  parentId: string | null;
  position: number;
  topic: string | null;
  nsfw: boolean;
  rateLimitPerUser: number;
  bitrate: number | null;
  userLimit: number | null;
  overwrites: OverwriteSnapshot[];
}

export interface ServerSnapshot {
  guildName: string;
  roles: RoleSnapshot[];
  channels: ChannelSnapshot[];
  /** Cargo → membros que tinham ele (para devolver os cargos recriados). */
  members: Record<string, string[]>;
}

/** Quantas cópias manter (as mais antigas são apagadas). */
const BACKUPS_KEPT = 7;

export async function saveServerBackup(snapshot: ServerSnapshot, createdBy: string): Promise<{ id: string; createdAt: Date }> {
  const backup = await prisma.serverBackup.create({
    data: {
      createdBy,
      roles: snapshot.roles.length,
      channels: snapshot.channels.length,
      data: snapshot as unknown as Prisma.InputJsonValue,
    },
    select: { id: true, createdAt: true },
  });
  const old = await prisma.serverBackup.findMany({ orderBy: { createdAt: "desc" }, skip: BACKUPS_KEPT, select: { id: true } });
  if (old.length > 0) await prisma.serverBackup.deleteMany({ where: { id: { in: old.map((b) => b.id) } } });
  return backup;
}

export function listServerBackups(db: Db = prisma): Promise<{ id: string; createdBy: string; roles: number; channels: number; createdAt: Date }[]> {
  return db.serverBackup.findMany({
    orderBy: { createdAt: "desc" },
    select: { id: true, createdBy: true, roles: true, channels: true, createdAt: true },
  });
}

export async function getServerBackup(id: string): Promise<{ id: string; createdAt: Date; snapshot: ServerSnapshot } | null> {
  const backup = await prisma.serverBackup.findUnique({ where: { id } });
  return backup ? { id: backup.id, createdAt: backup.createdAt, snapshot: backup.data as unknown as ServerSnapshot } : null;
}

export async function latestBackupAt(): Promise<Date | null> {
  const last = await prisma.serverBackup.findFirst({ orderBy: { createdAt: "desc" }, select: { createdAt: true } });
  return last?.createdAt ?? null;
}

/**
 * O que falta no servidor em relação à cópia (por ID): só isso é recriado,
 * nada que existe hoje é apagado ou alterado.
 */
export function missingFromServer(
  snapshot: ServerSnapshot,
  current: { roleIds: Set<string>; channelIds: Set<string> },
): { roles: RoleSnapshot[]; channels: ChannelSnapshot[] } {
  return {
    roles: snapshot.roles.filter((r) => !current.roleIds.has(r.id)).sort((a, b) => a.position - b.position),
    // Categorias primeiro (os canais dentro delas dependem delas).
    channels: snapshot.channels
      .filter((c) => !current.channelIds.has(c.id))
      .sort((a, b) => (a.type === 4 ? 0 : 1) - (b.type === 4 ? 0 : 1) || a.position - b.position),
  };
}
