import { describe, expect, it } from "vitest";
import { buildPixPayload, crc16, normalizePixText, normalizeTxid } from "../src/modules/payments/pix-code.js";

describe("PIX copia e cola", () => {
  it("calcula o CRC16 no padrão CCITT", () => {
    expect(crc16("123456789")).toBe("29B1");
  });

  it("confere com o exemplo do manual do Banco Central", () => {
    const body =
      "00020126580014br.gov.bcb.pix0136123e4567-e12b-12d1-a456-426655440000" +
      "5204000053039865802BR5913Fulano de Tal6008BRASILIA62070503***6304";
    expect(crc16(body)).toBe("1D3D");
  });

  it("monta o código com valor, nome, cidade e identificador do pedido", () => {
    const code = buildPixPayload({
      key: "123e4567-e89b-12d3-a456-426614174000",
      merchantName: "Loja Exemplo Ltda",
      merchantCity: "Camboriú",
      amountCents: 1990,
      txid: "PED-6S5H4URR",
      description: "PED-6S5H4URR",
    });
    expect(code.startsWith("000201")).toBe(true);
    expect(code).toContain("0014br.gov.bcb.pix0136123e4567-e89b-12d3-a456-426614174000");
    expect(code).toContain("540519.90");
    expect(code).toContain("5917Loja Exemplo Ltda");
    expect(code).toContain("6008Camboriu");
    expect(code).toContain("62150511PED6S5H4URR");
    expect(code.slice(-8, -4)).toBe("6304");
    expect(code.slice(-4)).toBe(crc16(code.slice(0, -4)));
  });

  it("com chave longa (e-mail grande), deixa a mensagem de fora para caber no limite", () => {
    const key = `${"a".repeat(55)}@exemplo.com.br`; // 70 caracteres
    const code = buildPixPayload({ key, merchantName: "Loja", merchantCity: "Itajai", amountCents: 500, txid: "PED-1", description: "PED-1" });
    expect(code).toContain(`01${key.length}${key}`);
    expect(code).not.toContain("0205PED-1");
    expect(code.slice(-4)).toBe(crc16(code.slice(0, -4)));
  });

  it("recusa valor zero ou negativo", () => {
    const base = { key: "k", merchantName: "A", merchantCity: "B", txid: "X" };
    expect(() => buildPixPayload({ ...base, amountCents: 0 })).toThrow();
    expect(() => buildPixPayload({ ...base, amountCents: -5 })).toThrow();
  });

  it("limpa acentos e respeita os limites de tamanho", () => {
    expect(normalizePixText("São José dos Campos", 15)).toBe("Sao Jose dos Ca");
    expect(normalizeTxid("PED-ABC")).toBe("PEDABC");
    expect(normalizeTxid("---")).toBe("***");
  });
});
