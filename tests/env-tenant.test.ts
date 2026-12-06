// A configuração falha fechada: um bot sem TENANT_ID nunca vira a central do Kernyx (que vê e suspende
// todas as lojas), e um bot de cliente cobra licença mesmo se a linha LICENSE_ENFORCED sumir do .env.
import { describe, expect, it } from "vitest";
import { parseEnv } from "../src/config/env.js";

const base = {
  DISCORD_TOKEN: "x".repeat(70),
  DISCORD_CLIENT_ID: "100000000000000000",
  DISCORD_GUILD_ID: "100000000000000001",
  DATABASE_URL: "postgresql://u:p@localhost:5432/db",
};

describe("configuração de loja/central", () => {
  it("sem TENANT_ID: loja própria comum (não é a central e não cobra licença)", () => {
    const env = parseEnv(base);
    expect(env.TENANT_ID).not.toBe("kernyx");
    expect(env.LICENSE_ENFORCED).toBe(false);
  });

  it("TENANT_ID=kernyx: a central, sem cobrança de licença", () => {
    const env = parseEnv({ ...base, TENANT_ID: "kernyx" });
    expect(env.TENANT_ID).toBe("kernyx");
    expect(env.LICENSE_ENFORCED).toBe(false);
  });

  it("bot de cliente sem a linha LICENSE_ENFORCED: cobra licença mesmo assim", () => {
    expect(parseEnv({ ...base, TENANT_ID: "loja-do-joao" }).LICENSE_ENFORCED).toBe(true);
  });

  it("LICENSE_ENFORCED explícito vale", () => {
    expect(parseEnv({ ...base, TENANT_ID: "loja-do-joao", LICENSE_ENFORCED: "false" }).LICENSE_ENFORCED).toBe(false);
    expect(parseEnv({ ...base, TENANT_ID: "kernyx", LICENSE_ENFORCED: "true" }).LICENSE_ENFORCED).toBe(true);
  });
});
