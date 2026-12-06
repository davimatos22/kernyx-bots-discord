import { describe, expect, it } from "vitest";
import {
  couponDiscount,
  couponProblem,
  describeCoupon,
  normalizeCouponCode,
  type CouponRules,
} from "../src/modules/coupons/coupon.rules.js";

const base: CouponRules = {
  code: "BEMVINDO",
  type: "PERCENT",
  value: 10,
  minOrderCents: 0,
  maxUses: null,
  usesCount: 0,
  perUserLimit: 1,
  expiresAt: null,
  active: true,
};
const now = new Date("2026-10-07T12:00:00Z");

describe("cupons", () => {
  it("normaliza o código", () => {
    expect(normalizeCouponCode(" bemvindo10 ")).toBe("BEMVINDO10");
    expect(normalizeCouponCode("BLACK-FRIDAY_25")).toBe("BLACK-FRIDAY_25");
    expect(normalizeCouponCode("ab")).toBeNull();
    expect(normalizeCouponCode("com espaço")).toBeNull();
    expect(normalizeCouponCode("ç!@#")).toBeNull();
  });

  it("calcula desconto percentual arredondando para baixo", () => {
    expect(couponDiscount({ type: "PERCENT", value: 10 }, 1999)).toBe(199);
    expect(couponDiscount({ type: "PERCENT", value: 15 }, 2000)).toBe(300);
  });

  it("calcula desconto fixo", () => {
    expect(couponDiscount({ type: "FIXED", value: 500 }, 2000)).toBe(500);
  });

  it("nunca deixa o total abaixo de R$ 0,01", () => {
    expect(couponDiscount({ type: "PERCENT", value: 100 }, 2000)).toBe(1999);
    expect(couponDiscount({ type: "FIXED", value: 5000 }, 2000)).toBe(1999);
    expect(couponDiscount({ type: "FIXED", value: 5000 }, 1)).toBe(0);
  });

  it("aceita um cupom válido", () => {
    expect(couponProblem(base, { subtotalCents: 1000, now, userUses: 0 })).toBeNull();
  });

  it.each([
    [{ active: false }, "desativado"],
    [{ expiresAt: new Date("2026-10-01T00:00:00Z") }, "expirou"],
    [{ maxUses: 5, usesCount: 5 }, "esgotou"],
    [{ minOrderCents: 5000 }, "a partir de"],
  ] as const)("recusa cupom inválido (%o)", (override, message) => {
    expect(couponProblem({ ...base, ...override }, { subtotalCents: 1000, now, userUses: 0 })).toContain(message);
  });

  it("respeita o limite por cliente", () => {
    expect(couponProblem(base, { subtotalCents: 1000, now, userUses: 1 })).toContain("já usou");
    expect(couponProblem({ ...base, perUserLimit: null }, { subtotalCents: 1000, now, userUses: 9 })).toBeNull();
  });

  it("descreve o desconto", () => {
    expect(describeCoupon({ type: "PERCENT", value: 10 })).toBe("10% de desconto");
    expect(describeCoupon({ type: "FIXED", value: 500 }).replace(/\s/g, " ")).toBe("R$ 5,00 de desconto");
  });
});
