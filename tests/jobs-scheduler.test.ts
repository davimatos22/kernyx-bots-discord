// Rotinas automáticas: uma rodada travada não pode sumir em silêncio (avisa no log de erro), e ao
// desligar o bot todas as rotinas param (para não rodar nada no meio do desligamento).
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { every, stopJobs } from "../src/discord/jobs/index.js";
import { logger } from "../src/lib/logger.js";

describe("agenda das rotinas", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    stopJobs();
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it("rodada travada avisa no log de erro (uma vez) e não roda em dobro", async () => {
    const errors = vi.spyOn(logger, "error").mockImplementation((() => undefined) as never);
    let starts = 0;
    every(60_000, "teste travada", () => {
      starts += 1;
      return new Promise<void>(() => undefined); // nunca termina
    });
    await vi.advanceTimersByTimeAsync(30 * 60_000);
    expect(starts).toBe(1);
    const stuck = errors.mock.calls.filter((args) => args.some((arg) => String(arg).includes("teste travada")));
    expect(stuck).toHaveLength(1);
  });

  it("stopJobs para todas as rotinas", async () => {
    let runs = 0;
    every(1_000, "teste parar", async () => {
      runs += 1;
    });
    await vi.advanceTimersByTimeAsync(3_500);
    const before = runs;
    stopJobs();
    await vi.advanceTimersByTimeAsync(10_000);
    expect(runs).toBe(before);
  });
});
