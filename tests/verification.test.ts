import pngjs from "pngjs";
import { beforeEach, describe, expect, it } from "vitest";
import {
  CAPTCHA_ALPHABET,
  CAPTCHA_LENGTH,
  generateCaptchaCode,
  normalizeCaptchaAnswer,
  renderCaptchaPng,
} from "../src/modules/security/captcha.js";
import {
  accountAgeDays,
  checkAnswer,
  isLocked,
  LOCKOUT_MS,
  MANUAL_LOCK_UNTIL,
  recordVerification,
  resetVerificationState,
  startChallenge,
} from "../src/modules/security/verification.service.js";

describe("captcha", () => {
  it("gera códigos só com letras e números que não se confundem", () => {
    for (let i = 0; i < 200; i++) {
      const code = generateCaptchaCode();
      expect(code).toHaveLength(CAPTCHA_LENGTH);
      for (const char of code) expect(CAPTCHA_ALPHABET).toContain(char);
    }
    expect(CAPTCHA_ALPHABET).not.toMatch(/[S5Z2B8O0I1L]/);
  });

  it("desenha uma imagem PNG válida", () => {
    const image = pngjs.PNG.sync.read(renderCaptchaPng("3A7KX"));
    expect(image.width).toBe(280);
    expect(image.height).toBe(96);
  });

  it("aceita a resposta em minúsculas e com espaços", () => {
    expect(normalizeCaptchaAnswer(" 3a7 kx ")).toBe("3A7KX");
  });
});

describe("verificação", () => {
  beforeEach(() => resetVerificationState());

  it("aceita o código certo", () => {
    const challenge = startChallenge("u1", 0);
    if (!challenge.ok) throw new Error("bloqueado");
    expect(checkAnswer("u1", challenge.code.toLowerCase(), 1000)).toEqual({ status: "ok" });
  });

  it("cada código vale uma tentativa e expira", () => {
    const challenge = startChallenge("u1", 0);
    if (!challenge.ok) throw new Error("bloqueado");
    expect(checkAnswer("u1", "XXXXX", 1000).status).toBe("wrong");
    expect(checkAnswer("u1", challenge.code, 2000).status).toBe("expired");

    const late = startChallenge("u2", 0);
    if (!late.ok) throw new Error("bloqueado");
    expect(checkAnswer("u2", late.code, 10 * 60_000).status).toBe("expired");
  });

  it("depois de 3 erros espera 5 minutos", () => {
    for (let i = 0; i < 2; i++) {
      startChallenge("u1", 0);
      expect(checkAnswer("u1", "ERRADO", 0).status).toBe("wrong");
    }
    startChallenge("u1", 0);
    expect(checkAnswer("u1", "ERRADO", 0).status).toBe("locked");
    expect(startChallenge("u1", 1000).ok).toBe(false);
    expect(startChallenge("u1", LOCKOUT_MS + 1).ok).toBe(true);
  });

  it("detecta muitas verificações por minuto (ataque)", () => {
    for (let i = 0; i < 5; i++) expect(recordVerification(5, i * 1000)).toBe(false);
    expect(recordVerification(5, 5000)).toBe(true);
    expect(recordVerification(5, 120_000)).toBe(false);
    expect(recordVerification(0, 120_001)).toBe(false);
  });

  it("calcula a idade da conta e o trancamento", () => {
    expect(accountAgeDays(0, 3 * 86_400_000 + 5)).toBe(3);
    expect(isLocked(null)).toBe(false);
    expect(isLocked(MANUAL_LOCK_UNTIL)).toBe(true);
    expect(isLocked(new Date(Date.now() - 1000).toISOString())).toBe(false);
  });
});
