// Painel de vendas: comparação com o período anterior e a imagem do resumo.
import { describe, expect, it } from "vitest";
import { revenueChange, salesPanelImageInput } from "../src/discord/ui/panel.ui.js";
import { renderSalesPanelPng } from "../src/modules/branding/render.js";

/** O formatBRL usa espaço que não quebra (U+00A0) entre "R$" e o valor. */
const plain = <T,>(value: T): T => JSON.parse(JSON.stringify(value).replace(/\u00a0/g, " ")) as T;

describe("painel de vendas", () => {
  it("compara com o período anterior em palavras simples", () => {
    expect(plain(revenueChange({ period: "7d", revenueCents: 11_200, previousRevenueCents: 10_000 }))).toEqual({
      text: "12% em relação aos 7 dias anteriores",
      trend: "up",
    });
    expect(plain(revenueChange({ period: "today", revenueCents: 5_000, previousRevenueCents: 10_000 }))).toEqual({
      text: "50% em relação a ontem",
      trend: "down",
    });
    expect(plain(revenueChange({ period: "30d", revenueCents: 9_990, previousRevenueCents: 0 }))).toEqual({
      text: "R$ 99,90 a mais que os 30 dias anteriores",
      trend: "up",
    });
    expect(plain(revenueChange({ period: "today", revenueCents: 100, previousRevenueCents: 100 }))).toEqual({ text: "igual a ontem", trend: "flat" });
    expect(plain(revenueChange({ period: "today", revenueCents: 0, previousRevenueCents: 0 }))).toBeNull(); // nada a comparar
    expect(plain(revenueChange({ period: "all", revenueCents: 100, previousRevenueCents: null }))).toBeNull();
  });

  it("monta a imagem com o faturamento, os pedidos (no plural certo) e uma barra por dia", () => {
    const stats = {
      period: "7d",
      since: new Date(),
      revenueCents: 128_450,
      previousRevenueCents: 100_000,
      discountCents: 0,
      paidOrders: 1,
      couponOrders: 0,
      createdOrders: 2,
      lostOrders: 1,
      averageTicketCents: 128_450,
      conversion: 0.5,
      daily: Array.from({ length: 7 }, (_, i) => ({ label: `0${i + 1}/10`, revenueCents: i === 6 ? 128_450 : 0, orders: i === 6 ? 1 : 0 })),
      topProducts: [],
      topCustomers: [],
      lowStock: [],
      queue: { pendingPayment: 0, waitingReview: 0, awaitingDelivery: 0, openTickets: 0 },
    } as const;
    const input = salesPanelImageInput({ ...stats, daily: [...stats.daily], topProducts: [], topCustomers: [], lowStock: [] }, "#5865F2");
    expect(plain(input.revenue)).toBe("R$ 1.284,50");
    expect(plain(input.details)).toBe("1 pedido pago · valor médio por pedido R$ 1.284,50 · 50% dos pedidos foram pagos");
    expect(input.bars).toHaveLength(7);
    const png = renderSalesPanelPng(input);
    expect(png.subarray(1, 4).toString("latin1")).toBe("PNG");
    expect(png.readUInt32BE(16)).toBe(1200); // largura
    expect(png.readUInt32BE(20)).toBe(560); // altura
  });
});
