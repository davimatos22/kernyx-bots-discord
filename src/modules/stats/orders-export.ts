// Exportação dos pedidos em planilha (CSV no formato do Excel em português: separado por ";"
// e com vírgula nos centavos). Só a administração da loja usa (/painel → Exportar planilha).
import { STORE_TIMEZONE } from "../../config/constants.js";
import { type Db, prisma } from "../../database/client.js";
import { ORDER_STATUS_LABELS } from "../orders/order-status.js";
import { startOfDay } from "../../utils/dates.js";
import { STATS_PERIODS, type StatsPeriod } from "./stats.service.js";

/** Limite de pedidos por planilha (o arquivo continua pequeno para o Discord). */
export const EXPORT_LIMIT = 5000;

const dateFormat = new Intl.DateTimeFormat("pt-BR", {
  timeZone: STORE_TIMEZONE,
  day: "2-digit",
  month: "2-digit",
  year: "numeric",
  hour: "2-digit",
  minute: "2-digit",
});

/**
 * Uma célula da planilha. Textos que começam com = + - @ (ou tab/enter) ganham um apóstrofo:
 * assim um nome de cliente como "=HIPERLINK(...)" não vira fórmula ao abrir no Excel.
 */
export function csvCell(value: string | number | null | undefined): string {
  if (value === null || value === undefined) return "";
  let text = String(value);
  if (/^[=+\-@\t\r]/.test(text)) text = `'${text}`;
  return /[";\n\r]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

const money = (cents: number) => (cents / 100).toFixed(2).replace(".", ",");

export async function ordersCsv(period: StatsPeriod, now = new Date(), db: Db = prisma): Promise<{ csv: string; count: number; truncated: boolean }> {
  const days = STATS_PERIODS[period].days;
  const since = days === null ? null : startOfDay(now, STORE_TIMEZONE, days - 1);
  const orders = await db.order.findMany({
    where: since ? { createdAt: { gte: since } } : {},
    orderBy: { createdAt: "desc" },
    take: EXPORT_LIMIT + 1,
    include: { items: { select: { productName: true, quantity: true } }, user: { select: { discordId: true, username: true } } },
  });
  const truncated = orders.length > EXPORT_LIMIT;
  const header = [
    "Pedido",
    "Criado em",
    "Pago em",
    "Status",
    "Cliente",
    "ID do cliente",
    "Itens",
    "Subtotal (R$)",
    "Desconto (R$)",
    "Total (R$)",
    "Cupom",
    "Forma de pagamento",
    "Cobrança no Mercado Pago",
  ];
  const lines = orders.slice(0, EXPORT_LIMIT).map((o) =>
    [
      o.code,
      dateFormat.format(o.createdAt),
      o.paidAt ? dateFormat.format(o.paidAt) : null,
      ORDER_STATUS_LABELS[o.status].replace(/^\S+\s/, ""),
      o.user.username,
      o.user.discordId,
      o.items.map((i) => `${i.quantity}x ${i.productName}`).join(" | "),
      money(o.subtotalCents),
      money(o.discountCents),
      money(o.totalCents),
      o.couponCode,
      o.paymentMethod === "MERCADO_PAGO" ? "Mercado Pago" : "PIX manual",
      o.providerOrderId,
    ]
      .map(csvCell)
      .join(";"),
  );
  // BOM no começo: o Excel reconhece os acentos.
  return { csv: `﻿${[header.map(csvCell).join(";"), ...lines].join("\r\n")}\r\n`, count: Math.min(orders.length, EXPORT_LIMIT), truncated };
}
