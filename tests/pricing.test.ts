import { describe, expect, it } from "vitest";
import { currentPriceCents, promoActive, promoPercent } from "../src/modules/products/pricing.js";

const now = new Date("2026-10-08T12:00:00Z");
const base = { priceCents: 3000, promoPriceCents: null, promoEndsAt: null };

describe("preço com promoção", () => {
  it("sem promoção, vale o preço normal", () => {
    expect(currentPriceCents(base, now)).toBe(3000);
    expect(promoActive(base, now)).toBe(false);
  });

  it("promoção valendo até a hora marcada", () => {
    const promo = { priceCents: 3000, promoPriceCents: 2100, promoEndsAt: new Date("2026-10-08T13:00:00Z") };
    expect(currentPriceCents(promo, now)).toBe(2100);
    expect(promoPercent(promo)).toBe(30);
    expect(currentPriceCents(promo, new Date("2026-10-08T13:00:00Z"))).toBe(3000);
  });

  it("promoção mais cara que o normal é ignorada", () => {
    expect(currentPriceCents({ priceCents: 1000, promoPriceCents: 1500, promoEndsAt: new Date("2030-01-01") }, now)).toBe(1000);
  });
});
