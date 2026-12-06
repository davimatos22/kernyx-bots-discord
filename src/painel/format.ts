// Formatação do painel: dinheiro em centavos (formatBRL) e datas no fuso da loja (America/Sao_Paulo).
import { STORE_TIMEZONE } from "../config/constants.js";
import { formatBRL } from "../utils/money.js";

export { formatBRL };

const dateTime = new Intl.DateTimeFormat("pt-BR", {
  timeZone: STORE_TIMEZONE,
  day: "2-digit",
  month: "2-digit",
  year: "numeric",
  hour: "2-digit",
  minute: "2-digit",
});
const dateOnly = new Intl.DateTimeFormat("pt-BR", { timeZone: STORE_TIMEZONE, day: "2-digit", month: "2-digit", year: "numeric" });

export function formatDateTime(date: Date | null | undefined): string {
  return date ? dateTime.format(date).replace(",", "") : "—";
}

export function formatDate(date: Date | null | undefined): string {
  return date ? dateOnly.format(date) : "—";
}

/** "há 5 min", "há 3 h", "há 2 dias" (passado) ou "em 3 h" (futuro). */
export function formatRelative(date: Date, now = new Date()): string {
  const diff = date.getTime() - now.getTime();
  const minutes = Math.round(Math.abs(diff) / 60_000);
  const text =
    minutes < 1 ? "agora" : minutes < 60 ? `${minutes} min` : minutes < 48 * 60 ? `${Math.round(minutes / 60)} h` : `${Math.round(minutes / 1440)} dias`;
  if (text === "agora") return text;
  return diff < 0 ? `há ${text}` : `em ${text}`;
}

export function formatPercent(value: number | null): string {
  return value === null ? "—" : `${Math.round(value * 100)}%`;
}

export function avatarUrl(discordId: string, avatar: string | null): string | null {
  return avatar && /^[a-z0-9_]+$/i.test(avatar) ? `https://cdn.discordapp.com/avatars/${discordId}/${avatar}.png?size=64` : null;
}
