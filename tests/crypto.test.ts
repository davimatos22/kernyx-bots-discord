import { describe, expect, it } from "vitest";
import { decryptSecret, encryptSecret, SecretError, sha256, signToken, verifyToken } from "../src/lib/crypto.js";

const otherKey = Buffer.alloc(32, 9);

describe("segredos guardados no banco", () => {
  it("cifra e lê de volta, e o texto guardado não mostra o segredo", () => {
    const stored = encryptSecret("APP_USR-1234-segredo");
    expect(stored.startsWith("v1:")).toBe(true);
    expect(stored).not.toContain("APP_USR");
    expect(decryptSecret(stored)).toBe("APP_USR-1234-segredo");
    // Cada vez sai diferente (vetor aleatório).
    expect(encryptSecret("APP_USR-1234-segredo")).not.toBe(stored);
  });

  it("recusa texto alterado ou chave errada", () => {
    const stored = encryptSecret("segredo");
    const raw = Buffer.from(stored.slice(3), "base64");
    raw[raw.length - 1]! ^= 1;
    expect(() => decryptSecret(`v1:${raw.toString("base64")}`)).toThrow(SecretError);
    expect(() => decryptSecret(stored, otherKey)).toThrow(SecretError);
    expect(() => decryptSecret("v2:abc")).toThrow(SecretError);
  });
});

describe("links assinados", () => {
  it("vale dentro do prazo e com a assinatura certa", () => {
    const token = signToken({ tenant: "loja-x", user: "1" }, 60);
    expect(verifyToken<{ tenant: string }>(token)?.tenant).toBe("loja-x");
  });

  it("recusa vencido, alterado ou assinado com outra chave", () => {
    const now = Date.now();
    expect(verifyToken(signToken({ a: 1 }, 60, undefined, now - 61_000), undefined, now)).toBeNull();
    const [body, signature] = signToken({ tenant: "loja-x" }, 60).split(".");
    const forged = Buffer.from(JSON.stringify({ tenant: "outra-loja", exp: Math.floor(now / 1000) + 60 })).toString("base64url");
    expect(verifyToken(`${forged}.${signature}`)).toBeNull();
    expect(verifyToken(`${body}.${signature}x`)).toBeNull();
    expect(verifyToken(signToken({ a: 1 }, 60, otherKey))).toBeNull();
    expect(verifyToken("lixo")).toBeNull();
  });

  it("resumo sha256 é estável e não revela o valor", () => {
    expect(sha256("abc")).toBe(sha256("abc"));
    expect(sha256("abc")).not.toContain("abc");
  });
});
