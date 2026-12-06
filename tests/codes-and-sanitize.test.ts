import { describe, expect, it } from "vitest";
import { sanitizeForLog } from "../src/lib/sanitize.js";
import { generateOrderCode, normalizeOrderCode } from "../src/utils/codes.js";

describe("códigos de pedido", () => {
  it("geram o formato PED-XXXXXXXX sem caracteres ambíguos", () => {
    for (let i = 0; i < 200; i++) {
      expect(generateOrderCode()).toMatch(/^PED-[2-9A-HJKMNP-Z]{8}$/);
    }
  });

  it("normalizam o que o cliente digita", () => {
    expect(normalizeOrderCode(" ped-ab23cd45 ")).toBe("PED-AB23CD45");
    expect(normalizeOrderCode("AB23CD45")).toBe("PED-AB23CD45");
  });
});

describe("sanitizeForLog", () => {
  it("oculta campos sensíveis em qualquer nível", () => {
    const result = sanitizeForLog({
      token: "abc",
      nested: { accessToken: "x", deliveryContent: "chave-secreta", ok: 1 },
      keys: ["AAA"],
    }) as { token: string; keys: string; nested: { accessToken: string; deliveryContent: string; ok: number } };
    expect(result.token).toBe("[OCULTO]");
    expect(result.nested.accessToken).toBe("[OCULTO]");
    expect(result.nested.deliveryContent).toBe("[OCULTO]");
    expect(result.nested.ok).toBe(1);
    expect(result.keys).toBe("[OCULTO]");
  });
});

describe("formatDuration", () => {
  it("mostra o prazo em horas e minutos", async () => {
    const { formatDuration } = await import("../src/utils/text.js");
    expect(formatDuration(180)).toBe("3 horas");
    expect(formatDuration(60)).toBe("1 hora");
    expect(formatDuration(90)).toBe("1 hora e 30 minutos");
    expect(formatDuration(45)).toBe("45 minutos");
    expect(formatDuration(1)).toBe("1 minuto");
  });
});
