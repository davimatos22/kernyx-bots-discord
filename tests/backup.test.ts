import { describe, expect, it } from "vitest";
import { missingFromServer, type ServerSnapshot } from "../src/modules/security/backup.service.js";

const channel = (id: string, type: number, position: number) => ({
  id,
  name: `canal-${id}`,
  type,
  parentId: null,
  position,
  topic: null,
  nsfw: false,
  rateLimitPerUser: 0,
  bitrate: null,
  userLimit: null,
  overwrites: [],
});

const snapshot: ServerSnapshot = {
  guildName: "Servidor",
  roles: [
    { id: "r3", name: "Admin", color: 0, hoist: true, mentionable: false, permissions: "8", position: 3 },
    { id: "r1", name: "Membro", color: 0, hoist: false, mentionable: false, permissions: "0", position: 1 },
    { id: "r2", name: "VIP", color: 0, hoist: false, mentionable: false, permissions: "0", position: 2 },
  ],
  channels: [channel("c2", 0, 1), channel("cat", 4, 0), channel("c1", 0, 0), channel("c3", 2, 2)],
  members: {},
};

describe("cópia de segurança do servidor", () => {
  it("recria só o que sumiu: cargos de baixo para cima, categorias antes dos canais", () => {
    const missing = missingFromServer(snapshot, { roleIds: new Set(["r3"]), channelIds: new Set(["c3"]) });
    expect(missing.roles.map((r) => r.id)).toEqual(["r1", "r2"]);
    expect(missing.channels.map((c) => c.id)).toEqual(["cat", "c1", "c2"]);
  });

  it("nada some: nada a recriar", () => {
    const missing = missingFromServer(snapshot, {
      roleIds: new Set(["r1", "r2", "r3"]),
      channelIds: new Set(["c1", "c2", "c3", "cat"]),
    });
    expect(missing).toEqual({ roles: [], channels: [] });
  });
});
