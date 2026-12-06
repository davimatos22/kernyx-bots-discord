// Gera o "PIX copia e cola" (BR Code) seguindo o padrão do Banco Central.
// O mesmo texto vira o QR code. Não depende de banco nem de API externa.
//
// Formato: uma sequência de campos "ID (2 dígitos) + TAMANHO (2 dígitos) + VALOR",
// terminando com um CRC16 que o app do banco usa para conferir o código.

interface PixChargeInput {
  /** Chave PIX de quem recebe (aqui, a chave aleatória). */
  key: string;
  /** Nome de quem recebe (máx. 25 caracteres, sem acento). */
  merchantName: string;
  /** Cidade de quem recebe (máx. 15 caracteres, sem acento). */
  merchantCity: string;
  /** Valor em centavos. */
  amountCents: number;
  /** Identificador da cobrança (letras e números, máx. 25). */
  txid: string;
  /** Mensagem opcional mostrada no app do banco. */
  description?: string;
}

function field(id: string, value: string): string {
  if (value.length > 99) throw new Error(`Campo PIX ${id} passou de 99 caracteres.`);
  return `${id}${String(value.length).padStart(2, "0")}${value}`;
}

/** Remove acentos e caracteres fora do padrão, e corta no limite. */
export function normalizePixText(text: string, max: number): string {
  return text
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^A-Za-z0-9 .-]/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, max)
    .trim();
}

/** txid: apenas letras e números, até 25 caracteres. "***" quando vazio. */
export function normalizeTxid(txid: string): string {
  const clean = txid.replace(/[^A-Za-z0-9]/g, "").slice(0, 25);
  return clean.length > 0 ? clean : "***";
}

/** CRC16-CCITT (polinômio 0x1021, valor inicial 0xFFFF), exigido pelo padrão. */
export function crc16(payload: string): string {
  let crc = 0xffff;
  for (const byte of Buffer.from(payload, "utf8")) {
    crc ^= byte << 8;
    for (let bit = 0; bit < 8; bit++) {
      crc = crc & 0x8000 ? ((crc << 1) ^ 0x1021) & 0xffff : (crc << 1) & 0xffff;
    }
  }
  return crc.toString(16).toUpperCase().padStart(4, "0");
}

export function buildPixPayload(input: PixChargeInput): string {
  if (!Number.isSafeInteger(input.amountCents) || input.amountCents <= 0) {
    throw new Error("Valor do PIX inválido.");
  }

  const description = input.description ? normalizePixText(input.description, 40) : "";
  const account = field("00", "br.gov.bcb.pix") + field("01", input.key.trim());
  // O campo 26 cabe no máximo 99 caracteres: com uma chave longa (e-mail grande), a mensagem fica de fora.
  const withDescription = description ? account + field("02", description) : account;
  const merchantAccount = withDescription.length <= 99 ? withDescription : account;

  const payload =
    field("00", "01") +
    field("26", merchantAccount) +
    field("52", "0000") +
    field("53", "986") + // Real brasileiro
    field("54", (input.amountCents / 100).toFixed(2)) +
    field("58", "BR") +
    field("59", normalizePixText(input.merchantName, 25)) +
    field("60", normalizePixText(input.merchantCity, 15)) +
    field("62", field("05", normalizeTxid(input.txid))) +
    "6304";

  return payload + crc16(payload);
}
