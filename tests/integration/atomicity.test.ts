// Operações que precisam acontecer inteiras ou não acontecer:
// - encerrar um sorteio (marcar como encerrado e guardar os ganhadores);
// - guardar a lista dos bots do Kernyx (o Kex e a Nyx ligam juntos e não podem apagar um ao outro).
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { prisma } from "../../src/database/client.js";
import { rememberKernyxBot } from "../../src/discord/antinuke.js";
import { createGiveaway, finishGiveaway, toggleEntry } from "../../src/modules/giveaways/giveaway.service.js";
import { clearSettingsCache, getSettings } from "../../src/modules/settings/settings.service.js";
import { hasDatabase, resetDatabase } from "./helpers.js";

describe.skipIf(!hasDatabase)("operações inteiras", () => {
  beforeEach(async () => {
    await resetDatabase();
    clearSettingsCache();
    vi.restoreAllMocks();
  });
  afterAll(async () => {
    await resetDatabase();
    await prisma.$disconnect();
  });

  it("sorteio: se o sorteio dos ganhadores falhar, ele não fica encerrado sem ganhadores (tenta de novo depois)", async () => {
    const giveaway = await createGiveaway({ channelId: "100000000000000099", prize: "Teste", winnersCount: 1, minutes: 1, customersOnly: false, createdBy: "300000000000000001" });
    await toggleEntry(giveaway.id, "200000000000000001");
    vi.spyOn(prisma.giveawayEntry, "findMany").mockRejectedValueOnce(new Error("banco caiu"));
    await expect(finishGiveaway(giveaway.id)).rejects.toThrow("banco caiu");
    expect((await prisma.giveaway.findUniqueOrThrow({ where: { id: giveaway.id } })).endedAt).toBeNull();

    const result = await finishGiveaway(giveaway.id);
    expect(result?.winners).toEqual(["200000000000000001"]);
    expect(await finishGiveaway(giveaway.id)).toBeNull(); // uma vez só
  });

  it("lista dos bots do Kernyx: dois bots ligando juntos ficam os dois na lista", async () => {
    await getSettings(); // este processo (a Nyx) leu a lista vazia e guardou no cache
    // Enquanto isso, o outro processo (o Kex) gravou o próprio ID.
    await prisma.setting.upsert({
      where: { key: "kernyxBotIds" },
      create: { key: "kernyxBotIds", value: ["100000000000000001"], updatedBy: "system" },
      update: { value: ["100000000000000001"] },
    });
    await rememberKernyxBot("100000000000000002");
    clearSettingsCache();
    expect([...(await getSettings()).kernyxBotIds].sort()).toEqual(["100000000000000001", "100000000000000002"]);
  });

  it("lista dos bots do Kernyx: com muitos bots ao longo do tempo, a lista não some (senão o anti-ataque puniria os bots)", async () => {
    for (let n = 10; n < 22; n++) await rememberKernyxBot(`1000000000000000${n}`);
    clearSettingsCache();
    expect((await getSettings()).kernyxBotIds).toHaveLength(12);
  });
});
