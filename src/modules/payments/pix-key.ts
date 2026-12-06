// Chave PIX do modo manual: o próprio dono da loja configura em /config pagamentos.
// A chave não é segredo (ela aparece em todo QR code), mas é validada e normalizada no formato
// que os bancos esperam no "PIX copia e cola". Sem nada salvo, vale a do .env (instalação antiga).
import { env } from "../../config/env.js";
import { ValidationError } from "../../lib/errors.js";
import { getSettings } from "../settings/settings.service.js";
import { normalizePixText } from "./pix-code.js";

export type PixKeyType = "cpf" | "cnpj" | "email" | "phone" | "random";

export const PIX_KEY_TYPES: { value: PixKeyType; label: string; example: string }[] = [
  { value: "random", label: "Chave aleatória", example: "123e4567-e89b-12d3-a456-426614174000" },
  { value: "cpf", label: "CPF", example: "123.456.789-09" },
  { value: "cnpj", label: "CNPJ", example: "12.345.678/0001-95" },
  { value: "email", label: "E-mail", example: "loja@exemplo.com" },
  { value: "phone", label: "Celular", example: "(11) 99999-9999" },
];

export function isPixKeyType(value: string): value is PixKeyType {
  return PIX_KEY_TYPES.some((t) => t.value === value);
}

function digits(value: string): string {
  return value.replace(/\D/g, "");
}

/** Dígitos verificadores do CPF. */
export function isValidCpf(value: string): boolean {
  const cpf = digits(value);
  if (cpf.length !== 11 || /^(\d)\1{10}$/.test(cpf)) return false;
  const check = (length: number) => {
    let sum = 0;
    for (let i = 0; i < length; i++) sum += Number(cpf[i]) * (length + 1 - i);
    const rest = (sum * 10) % 11;
    return rest === 10 ? 0 : rest;
  };
  return check(9) === Number(cpf[9]) && check(10) === Number(cpf[10]);
}

/** Dígitos verificadores do CNPJ. */
export function isValidCnpj(value: string): boolean {
  const cnpj = digits(value);
  if (cnpj.length !== 14 || /^(\d)\1{13}$/.test(cnpj)) return false;
  const check = (length: number) => {
    const weights = length === 12 ? [5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2] : [6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2];
    const sum = weights.reduce((total, weight, i) => total + Number(cnpj[i]) * weight, 0);
    const rest = sum % 11;
    return rest < 2 ? 0 : 11 - rest;
  };
  return check(12) === Number(cnpj[12]) && check(13) === Number(cnpj[13]);
}

/** Valida a chave conforme o tipo e devolve no formato do PIX. Lança erro explicando o que corrigir. */
export function normalizePixKey(type: PixKeyType, raw: string): string {
  const value = raw.trim();
  switch (type) {
    case "cpf":
      if (!isValidCpf(value)) throw new ValidationError("CPF inválido. Confira os números (pode digitar com ou sem pontos).");
      return digits(value);
    case "cnpj":
      if (!isValidCnpj(value)) throw new ValidationError("CNPJ inválido. Confira os números (pode digitar com ou sem pontos).");
      return digits(value);
    case "email": {
      const email = value.toLowerCase();
      if (email.length > 77 || !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) throw new ValidationError("E-mail inválido.");
      return email;
    }
    case "phone": {
      let phone = digits(value);
      if (phone.length === 13 && phone.startsWith("55")) phone = phone.slice(2);
      // DDD (2 dígitos) + celular com 9 na frente (9 dígitos).
      if (phone.length !== 11 || phone[2] !== "9" || phone.startsWith("0")) {
        throw new ValidationError("Celular inválido. Use DDD + número, como (11) 99999-9999.");
      }
      return `+55${phone}`;
    }
    case "random": {
      const key = value.toLowerCase();
      if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(key)) {
        throw new ValidationError("Chave aleatória inválida. Ela tem 36 caracteres, como 123e4567-e89b-12d3-a456-426614174000.");
      }
      return key;
    }
  }
}

/** Nome de quem recebe (até 25 letras, sem acento). */
export function normalizeMerchantName(raw: string): string {
  const name = normalizePixText(raw, 25);
  if (name.length < 2) throw new ValidationError("Informe o nome de quem recebe (até 25 letras).");
  return name;
}

/** Cidade de quem recebe (até 15 letras, sem acento). */
export function normalizeMerchantCity(raw: string): string {
  const city = normalizePixText(raw, 15);
  if (city.length < 2) throw new ValidationError("Informe a cidade de quem recebe (até 15 letras).");
  return city;
}

/** "12345678909" → "123•••••909" (só para reconhecer a chave nas telas). */
export function maskPixKey(key: string): string {
  if (key.length <= 8) return `${key.slice(0, 2)}•••`;
  return `${key.slice(0, 4)}•••${key.slice(-4)}`;
}

export interface ManualPixConfig {
  key: string;
  merchantName: string;
  merchantCity: string;
  /** "loja" = configurado pelo dono no Discord; "arquivo" = .env da instalação. */
  source: "loja" | "arquivo";
}

/** PIX manual da loja: o configurado no Discord ou, se não houver, o do .env. null = sem PIX. */
export async function manualPixConfig(): Promise<ManualPixConfig | null> {
  const settings = await getSettings();
  if (settings.pixKey && settings.pixMerchantName && settings.pixMerchantCity) {
    return { key: settings.pixKey, merchantName: settings.pixMerchantName, merchantCity: settings.pixMerchantCity, source: "loja" };
  }
  if (env.PIX_KEY && env.PIX_MERCHANT_NAME && env.PIX_MERCHANT_CITY) {
    return { key: env.PIX_KEY, merchantName: env.PIX_MERCHANT_NAME, merchantCity: env.PIX_MERCHANT_CITY, source: "arquivo" };
  }
  return null;
}
