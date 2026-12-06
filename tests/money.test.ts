import { describe, expect, it } from "vitest";
import { formatBRL, parseBRL } from "../src/utils/money.js";

describe("parseBRL", () => {
  it.each([
    ["19,90", 1990],
    ["19.90", 1990],
    ["R$ 19,90", 1990],
    ["19", 1900],
    ["0,5", 50],
    ["1.234,56", 123456],
    ["1.000", 100000],
    ["1234.5", 123450],
  ])("converte %s em %i centavos", (input, cents) => {
    expect(parseBRL(input)).toBe(cents);
  });

  it.each(["", "abc", "19,999", "1,234.56", "-5", "19,90,00", "1e3"])("rejeita %s", (input) => {
    expect(parseBRL(input)).toBeNull();
  });
});

describe("formatBRL", () => {
  it("formata centavos como real brasileiro", () => {
    expect(formatBRL(1990).replace(/\s/g, " ")).toBe("R$ 19,90");
    expect(formatBRL(123456).replace(/\s/g, " ")).toBe("R$ 1.234,56");
  });
});
