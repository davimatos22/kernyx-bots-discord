import { randomInt } from "node:crypto";

// Sem letras/números ambíguos (0/O, 1/I/L) para facilitar a leitura pelo cliente.
const ALPHABET = "23456789ABCDEFGHJKMNPQRSTUVWXYZ";

function randomString(length: number): string {
  let out = "";
  for (let i = 0; i < length; i++) out += ALPHABET[randomInt(ALPHABET.length)];
  return out;
}

/** Código público do pedido, ex.: PED-7K3F9Q2M */
export function generateOrderCode(): string {
  return `PED-${randomString(8)}`;
}

/** Código curto para o usuário informar ao suporte quando der erro. */
export function generateErrorId(): string {
  return `ERR-${randomString(6)}`;
}

export function normalizeOrderCode(input: string): string {
  const code = input.trim().toUpperCase();
  return code.startsWith("PED-") ? code : `PED-${code}`;
}
