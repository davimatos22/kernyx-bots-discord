// Validação dos dados de produto enviados por administradores.
import { MAX_PRICE_CENTS, MIN_PRICE_CENTS } from "../../config/constants.js";
import type { DeliveryType, StockMode } from "../../generated/prisma/client.js";
import { ValidationError } from "../../lib/errors.js";
import { formatBRL } from "../../utils/money.js";
import { isHttpsUrl } from "../../utils/text.js";

export function validateName(name: string): string {
  const value = name.trim();
  if (value.length < 2 || value.length > 80) throw new ValidationError("O nome do produto deve ter de 2 a 80 caracteres.");
  return value;
}

export function validatePrice(cents: number): number {
  if (!Number.isInteger(cents) || cents < MIN_PRICE_CENTS || cents > MAX_PRICE_CENTS) {
    throw new ValidationError(
      `O preço deve estar entre ${formatBRL(MIN_PRICE_CENTS)} e ${formatBRL(MAX_PRICE_CENTS)}.`,
    );
  }
  return cents;
}

export function validateDescription(description: string | null): string | null {
  if (description === null) return null;
  const value = description.trim();
  if (value.length > 2000) throw new ValidationError("A descrição pode ter no máximo 2000 caracteres.");
  return value || null;
}

const DISCORD_CDN_HOSTS = new Set(["cdn.discordapp.com", "media.discordapp.net"]);

/**
 * Link de um anexo do Discord sem os parâmetros de validade (ex, is, hm). Guardado assim,
 * o Discord renova o link sozinho toda vez que mostra a imagem. null se não for anexo do Discord.
 */
export function discordAttachmentBase(value: string): string | null {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return null;
  }
  if (url.protocol !== "https:" || !DISCORD_CDN_HOSTS.has(url.hostname) || !url.pathname.startsWith("/attachments/")) return null;
  return `https://cdn.discordapp.com${url.pathname}`;
}

export function validateImageUrl(url: string | null): string | null {
  if (url === null) return null;
  const value = url.trim();
  if (!value) return null;
  if (value.length > 2000 || !isHttpsUrl(value)) {
    throw new ValidationError("A imagem precisa ser um link que começa com https://");
  }
  const { hostname, pathname } = new URL(value);
  if (DISCORD_CDN_HOSTS.has(hostname) && pathname.startsWith("/ephemeral-attachments/")) {
    throw new ValidationError("Esse link de imagem é temporário. Use o botão 🖼️ Foto para enviar a imagem.");
  }
  return discordAttachmentBase(value) ?? value;
}

/** Regras de combinação entre tipo de entrega e modo de estoque. */
function validateDeliveryAndStock(deliveryType: DeliveryType, stockMode: StockMode): void {
  if (deliveryType === "KEY" && stockMode !== "ITEMS") {
    throw new ValidationError("Produtos com entrega por chave/código usam o estoque \"Lista de chaves/códigos\".");
  }
  if (deliveryType !== "KEY" && stockMode === "ITEMS") {
    throw new ValidationError(
      "A lista de chaves/códigos só serve para entrega por chave/código. Para este produto, escolha Quantidade fixa ou Ilimitado.",
    );
  }
}

/**
 * Estoque de um produto novo. Na entrega por chave/código só existe um estoque possível (a lista de
 * chaves), então ele é escolhido sozinho em vez de dar erro e perder o formulário.
 */
export function resolveStockMode(deliveryType: DeliveryType, stockMode: StockMode): StockMode {
  const resolved = deliveryType === "KEY" ? "ITEMS" : stockMode;
  validateDeliveryAndStock(deliveryType, resolved);
  return resolved;
}

export function validateDeliveryContent(deliveryType: DeliveryType, content: string): string {
  const value = content.trim();
  if (deliveryType === "LINK") {
    if (!isHttpsUrl(value) || value.length > 2000) throw new ValidationError("O conteúdo de entrega precisa ser um link https:// válido.");
    return value;
  }
  if (deliveryType === "TEXT") {
    if (value.length < 1 || value.length > 3500) throw new ValidationError("O texto de entrega deve ter de 1 a 3500 caracteres.");
    return value;
  }
  throw new ValidationError("Este tipo de entrega não usa conteúdo fixo.");
}

export function validateStockCount(count: number): number {
  if (!Number.isInteger(count) || count < 0 || count > 1_000_000) {
    throw new ValidationError("A quantidade de estoque deve ser um número inteiro entre 0 e 1.000.000.");
  }
  return count;
}
