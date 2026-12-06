import { describe, expect, it } from "vitest";
import { dayKey, shortDayLabel, startOfDay } from "../src/utils/dates.js";

const TZ = "America/Sao_Paulo";

describe("datas no fuso da loja", () => {
  it("acha a meia-noite de Brasília (UTC-3)", () => {
    // 02:00 UTC do dia 8 ainda é dia 7 em Brasília (23:00).
    const date = new Date("2026-10-08T02:00:00Z");
    expect(startOfDay(date, TZ).toISOString()).toBe("2026-10-07T03:00:00.000Z");
    expect(startOfDay(date, TZ, 6).toISOString()).toBe("2026-10-01T03:00:00.000Z");
  });

  it("agrupa pelo dia local", () => {
    expect(dayKey(new Date("2026-10-08T02:00:00Z"), TZ)).toBe("2026-10-07");
    expect(dayKey(new Date("2026-10-08T03:00:00Z"), TZ)).toBe("2026-10-08");
    expect(shortDayLabel("2026-10-07")).toBe("07/10");
  });
});
