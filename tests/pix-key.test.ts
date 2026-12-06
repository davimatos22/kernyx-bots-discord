import { describe, expect, it } from "vitest";
import {
  isValidCnpj,
  isValidCpf,
  maskPixKey,
  normalizeMerchantCity,
  normalizeMerchantName,
  normalizePixKey,
} from "../src/modules/payments/pix-key.js";

describe("chave PIX do modo manual", () => {
  it("CPF e CNPJ: confere os dígitos e guarda só os números", () => {
    expect(isValidCpf("529.982.247-25")).toBe(true);
    expect(isValidCpf("529.982.247-24")).toBe(false);
    expect(isValidCpf("111.111.111-11")).toBe(false);
    expect(normalizePixKey("cpf", "529.982.247-25")).toBe("52998224725");
    expect(() => normalizePixKey("cpf", "123.456.789-00")).toThrow(/CPF inválido/);

    expect(isValidCnpj("11.222.333/0001-81")).toBe(true);
    expect(isValidCnpj("11.222.333/0001-80")).toBe(false);
    expect(normalizePixKey("cnpj", "11.222.333/0001-81")).toBe("11222333000181");
    expect(() => normalizePixKey("cnpj", "00.000.000/0000-00")).toThrow(/CNPJ inválido/);
  });

  it("celular: aceita com ou sem +55 e pontuação, e grava no formato do PIX", () => {
    expect(normalizePixKey("phone", "(11) 99999-8888")).toBe("+5511999998888");
    expect(normalizePixKey("phone", "+55 47 98888-7777")).toBe("+5547988887777");
    expect(() => normalizePixKey("phone", "(11) 3333-4444")).toThrow(/Celular inválido/); // fixo
    expect(() => normalizePixKey("phone", "99999-8888")).toThrow(/Celular inválido/); // sem DDD
  });

  it("e-mail e chave aleatória", () => {
    expect(normalizePixKey("email", "  Loja@Exemplo.com ")).toBe("loja@exemplo.com");
    expect(() => normalizePixKey("email", "loja@exemplo")).toThrow(/E-mail inválido/);
    expect(normalizePixKey("random", "123E4567-E89B-12D3-A456-426614174000")).toBe("123e4567-e89b-12d3-a456-426614174000");
    expect(() => normalizePixKey("random", "123e4567")).toThrow(/Chave aleatória inválida/);
  });

  it("nome e cidade: sem acento e no tamanho do padrão do PIX", () => {
    expect(normalizeMerchantName("João da Silva Comércio de Jogos")).toBe("Joao da Silva Comercio de");
    expect(normalizeMerchantCity("São José dos Campos")).toBe("Sao Jose dos Ca");
    expect(() => normalizeMerchantName("!")).toThrow();
  });

  it("nas telas aparece só parte da chave", () => {
    expect(maskPixKey("123e4567-e89b-12d3-a456-426614174000")).toBe("123e•••4000");
    expect(maskPixKey("52998224725")).toBe("5299•••4725");
  });
});
