import { describe, expect, it } from "vitest";
import { combineLicense, licenseAllows, licenseStatus } from "../src/modules/licenses/license.js";

const now = new Date("2026-10-09T12:00:00Z");
const days = (n: number) => new Date(now.getTime() + n * 86_400_000);
const written = { updatedAt: now.toISOString() };

describe("licença de cada bot", () => {
  it("sem controle de licença (loja do Kernyx), sempre liberado", () => {
    expect(licenseStatus("kex", {}, false, now)).toEqual({ state: "free" });
  });

  it("antes da central escrever, não bloqueia ninguém", () => {
    expect(licenseStatus("kex", {}, true, now).state).toBe("unchecked");
  });

  it("cliente com só o Kex: a Nyx não tem licença", () => {
    const licenses = { ...written, kex: days(10).toISOString() };
    expect(licenseStatus("kex", licenses, true, now)).toMatchObject({ state: "active" });
    expect(licenseStatus("nyx", licenses, true, now)).toEqual({ state: "expired", until: null });
    expect(licenseAllows(licenseStatus("nyx", licenses, true, now))).toBe(false);
  });

  it("cliente com os dois", () => {
    const licenses = { ...written, kex: days(5).toISOString(), nyx: days(5).toISOString() };
    expect(licenseAllows(licenseStatus("kex", licenses, true, now))).toBe(true);
    expect(licenseAllows(licenseStatus("nyx", licenses, true, now))).toBe(true);
  });

  it("venceu: 3 dias de tolerância e depois para", () => {
    expect(licenseStatus("kex", { ...written, kex: days(-1).toISOString() }, true, now).state).toBe("grace");
    expect(licenseAllows(licenseStatus("kex", { ...written, kex: days(-1).toISOString() }, true, now))).toBe(true);
    expect(licenseStatus("kex", { ...written, kex: days(-4).toISOString() }, true, now).state).toBe("expired");
  });

  it("sem prazo vale para sempre; data inválida conta como sem licença", () => {
    expect(licenseStatus("kex", { ...written, kex: null }, true, now)).toEqual({ state: "active", until: null });
    expect(licenseStatus("kex", { ...written, kex: "lixo" }, true, now).state).toBe("expired");
  });
});

describe("validade a partir das compras", () => {
  it("pega o maior prazo entre os cargos dos planos e o teste grátis", () => {
    expect(combineLicense([], null)).toBeUndefined();
    expect(combineLicense([], days(7))).toEqual(days(7));
    expect(combineLicense([{ expiresAt: days(30), removedAt: null }, { expiresAt: days(-10), removedAt: days(-10) }], days(7))).toEqual(days(30));
    // Um plano vencido continua contando a data (para mostrar desde quando venceu).
    expect(combineLicense([{ expiresAt: days(-2), removedAt: days(-2) }], null)).toEqual(days(-2));
    // Cargo sem prazo ativo = sem prazo; se já foi tirado, não vale mais.
    expect(combineLicense([{ expiresAt: null, removedAt: null }], null)).toBeNull();
    expect(combineLicense([{ expiresAt: null, removedAt: days(-1) }], null)).toBeUndefined();
  });
});
