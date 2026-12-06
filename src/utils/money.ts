// Dinheiro é sempre tratado como número inteiro de CENTAVOS.
// Isso evita erros de arredondamento (ex.: 0,1 + 0,2 ≠ 0,3).

const brl = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" });

/** 1990 → "R$ 19,90" */
export function formatBRL(cents: number): string {
  return brl.format(cents / 100);
}

/**
 * Converte texto digitado em centavos. Aceita: "19,90", "19.90", "R$ 19,90",
 * "1.234,56", "1234", "1.000". Retorna null se o formato for inválido.
 */
export function parseBRL(input: string): number | null {
  let text = input.trim().replace(/^R\$\s*/i, "").replace(/\s+/g, "");
  if (text.length === 0 || text.length > 20) return null;

  const hasComma = text.includes(",");
  const hasDot = text.includes(".");

  if (hasComma && hasDot) {
    // Formato brasileiro com milhar: 1.234,56
    if (!/^\d{1,3}(\.\d{3})+,\d{1,2}$/.test(text)) return null;
    text = text.replace(/\./g, "").replace(",", ".");
  } else if (hasComma) {
    if (!/^\d+,\d{1,2}$/.test(text)) return null;
    text = text.replace(",", ".");
  } else if (hasDot) {
    if (/^\d{1,3}(\.\d{3})+$/.test(text)) {
      text = text.replace(/\./g, ""); // 1.000 = mil
    } else if (!/^\d+\.\d{1,2}$/.test(text)) {
      return null;
    }
  } else if (!/^\d+$/.test(text)) {
    return null;
  }

  const [intPart = "0", decPart = ""] = text.split(".");
  const cents = Number(intPart) * 100 + Number(decPart.padEnd(2, "0"));
  return Number.isSafeInteger(cents) ? cents : null;
}
