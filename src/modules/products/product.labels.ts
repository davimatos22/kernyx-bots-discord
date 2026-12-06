// Textos e emojis exibidos para tipos de entrega e modos de estoque.
import type { DeliveryType, StockMode } from "../../generated/prisma/client.js";

export const DELIVERY_LABELS: Record<DeliveryType, string> = {
  TEXT: "📝 Texto (automática)",
  LINK: "🔗 Link (automática)",
  KEY: "🔑 Chave/código (automática)",
  FILE: "📁 Arquivo (automática)",
  MANUAL: "🤝 Manual (pela equipe)",
  ROLE: "🎖️ Cargo no servidor (automática)",
};

export const STOCK_MODE_LABELS: Record<StockMode, string> = {
  UNLIMITED: "♾️ Ilimitado",
  COUNTER: "🔢 Quantidade fixa",
  ITEMS: "🔑 Lista de chaves/códigos",
};

/** null = ilimitado */
export function availabilityLabel(available: number | null): string {
  if (available === null) return "✅ Disponível";
  if (available <= 0) return "❌ Esgotado";
  return `✅ ${available} ${available === 1 ? "unidade" : "unidades"}`;
}
