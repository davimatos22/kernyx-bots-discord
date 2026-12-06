// Cores e elementos visuais padronizados.
import type { OrderStatus } from "../../generated/prisma/client.js";

export const Colors = {
  success: 0x57f287,
  danger: 0xed4245,
  warning: 0xfee75c,
  info: 0x5865f2,
  neutral: 0x2b2d31,
  pix: 0x32bcad,
} as const;

export function hexToColor(hex: string): number {
  const parsed = Number.parseInt(hex.replace("#", ""), 16);
  return Number.isNaN(parsed) ? Colors.info : parsed;
}

/** Cor do embed do pedido conforme o status (a cor da loja enquanto está em andamento). */
export function orderStatusColor(status: OrderStatus, storeColor: number): number {
  switch (status) {
    case "PENDING":
      return Colors.pix;
    case "WAITING_PAYMENT":
      return Colors.warning;
    case "PAID":
      return storeColor;
    case "DELIVERED":
      return Colors.success;
    default:
      return Colors.danger;
  }
}

/** Barra de progresso: "▰▰▰▱▱" */
export function progressBar(value: number, max: number, size = 10): string {
  if (max <= 0) return "▱".repeat(size);
  const filled = Math.max(0, Math.min(size, Math.round((value / max) * size)));
  return "▰".repeat(filled) + "▱".repeat(size - filled);
}

/** Minigráfico em uma linha: "▁▂▅▇█▃" */
export function sparkline(values: number[]): string {
  const blocks = "▁▂▃▄▅▆▇█";
  const max = Math.max(...values, 0);
  if (max === 0) return "▁".repeat(values.length);
  return values.map((v) => blocks[Math.min(blocks.length - 1, Math.round((v / max) * (blocks.length - 1)))]).join("");
}
