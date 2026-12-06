// Arquivos .env de modelo: o .env.example e os que o npm run cliente gera passam na validação do env.ts.
// Um bloco colado no lugar errado (como "PAINEL_OPERADORES= — precisa estar escrito.") faria todos os
// processos pararem na hora para quem copiasse o modelo.
import { readFileSync } from "node:fs";
import dotenv from "dotenv";
import { describe, expect, it } from "vitest";
import { parseEnv } from "../src/config/env.js";
import { clientBotEnv, clientNyxEnv } from "../src/scripts/client-env.js";

/** O que cada um preenche com os dados do próprio bot (no modelo vem vazio de propósito). */
const FILLED_BY_OWNER = {
  DISCORD_TOKEN: "x".repeat(70),
  DISCORD_CLIENT_ID: "100000000000000000",
  DISCORD_GUILD_ID: "100000000000000001",
};

function envLines(text: string): { key: string; line: number }[] {
  return text
    .split(/\r?\n/)
    .map((raw, i) => ({ raw: raw.trim(), line: i + 1 }))
    .filter(({ raw }) => raw && !raw.startsWith("#"))
    .map(({ raw, line }) => {
      const match = /^([A-Z0-9_]+)=/.exec(raw);
      if (!match) throw new Error(`linha ${line} não é "CHAVE=valor": ${raw.slice(0, 40)}`);
      return { key: match[1]!, line };
    });
}

describe("arquivos .env de modelo", () => {
  it(".env.example: toda linha é CHAVE=valor, sem chave repetida, e passa na validação", () => {
    const text = readFileSync(".env.example", "utf8");
    const keys = envLines(text).map((l) => l.key);
    expect(new Set(keys).size).toBe(keys.length);
    const values = { ...dotenv.parse(text), ...FILLED_BY_OWNER };
    for (const key of Object.keys(FILLED_BY_OWNER)) expect(keys).toContain(key);
    expect(() => parseEnv(values)).not.toThrow();
    const env = parseEnv(values);
    expect(env.TENANT_ID).toBe("kernyx");
    expect(env.PAINEL_OPERADORES ?? []).toEqual([]);
  });

  it("o modelo antigo, com o bloco do painel no meio do TENANT_ID, seria recusado (o teste pega esse estrago)", () => {
    const broken = "TENANT_ID=kernyx\nPAINEL_OPERADORES= — precisa estar escrito.\n";
    expect(() => parseEnv({ ...dotenv.parse(broken), ...FILLED_BY_OWNER, DATABASE_URL: "postgresql://u:p@localhost:5432/db" })).toThrow(/PAINEL_OPERADORES/);
  });

  it("os .env que o npm run cliente gera passam na validação (bot da loja e Nyx)", () => {
    const base = {
      id: "loja-do-joao",
      name: "Loja do João",
      guild: "100000000000000777",
      databaseUrl: "postgresql://u:p@localhost:5432/db?schema=cliente_loja_do_joao",
      shared: ["SECRET_KEY=BwcHBwcHBwcHBwcHBwcHBwcHBwcHBwcHBwcHBwcHBwc=", "PUBLIC_URL=https://kernyx.test"],
    };
    const shop = clientBotEnv({ ...base, token: "y".repeat(70), app: "100000000000000888", modules: ["loja", "seguranca"], separateNyx: true, pix: null });
    const nyx = clientNyxEnv({ ...base, token: "z".repeat(70), app: "100000000000000999" });
    for (const text of [shop, nyx]) {
      const keys = envLines(text).map((l) => l.key);
      expect(new Set(keys).size).toBe(keys.length);
      const env = parseEnv(dotenv.parse(text));
      expect(env.TENANT_ID).toBe("loja-do-joao");
      expect(env.LICENSE_ENFORCED).toBe(true);
      expect(keys.some((k) => k.startsWith("PAINEL_"))).toBe(false);
    }
    expect(parseEnv(dotenv.parse(shop)).MODULES).toEqual(["loja"]);
    expect(parseEnv(dotenv.parse(nyx)).MODULES).toEqual(["seguranca"]);
  });
});
