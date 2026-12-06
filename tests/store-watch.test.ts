// Proteção contra uso indevido das lojas dos clientes: palavras suspeitas, sinais, alertas sem repetição
// e a suspensão na licença (sem banco).
import { describe, expect, it } from "vitest";
import { orderView } from "../src/discord/ui/order.ui.js";
import { licenseLine } from "../src/discord/license-notices.js";
import { licenseAllows, licenseStatus } from "../src/modules/licenses/license.js";
import {
  nextAlertState,
  signalsToAlert,
  type StoreReport,
  storeSignals,
  suspiciousWords,
} from "../src/modules/tenants/store-report.js";
import { sampleOrder } from "./fixtures/ui-samples.js";

const DAY = 86_400_000;

function report(overrides: Partial<StoreReport> = {}): StoreReport {
  return {
    generatedAt: new Date(),
    products: [],
    activeProducts: 0,
    sales30d: { count: 0, totalCents: 0 },
    undelivered: 0,
    unconfirmedClaims7d: 0,
    refunds7d: 0,
    pixKeyChanges7d: 0,
    lowReviews30d: 0,
    rating: { average: null, count: 0 },
    openTickets: 0,
    lastOrderAt: null,
    ...overrides,
  };
}

describe("palavras suspeitas nos produtos", () => {
  it("acha palavra inteira, sem acento e sem diferenciar maiúsculas", () => {
    expect(suspiciousWords("NITRO Gaming 1 mês")).toEqual(["nitro"]);
    expect(suspiciousWords("Pacote de CARTÕES e consulta CPF")).toEqual(["cpf", "consulta", "cartoes"]);
    // Proibidos a menores (ECA Digital) e pelo Mercado Pago: viram sinal para a equipe do Kernyx conferir.
    expect(suspiciousWords("Rifa de skin rara")).toEqual(["rifa"]);
    expect(suspiciousWords("Caixa misteriosa premiada")).toEqual(["caixa misteriosa"]);
    expect(suspiciousWords("Vape descartável sabor uva")).toEqual(["vape"]);
    expect(suspiciousWords("Pack +18 conteúdo adulto")).toEqual(["conteudo adulto"]);
    expect(suspiciousWords("Apostas esportivas")).toEqual(["apostas"]);
    expect(suspiciousWords("Contas de Valorant full acesso")).toEqual(["contas", "full acesso"]);
  });

  it("não marca produtos comuns nem pedaços de palavras", () => {
    expect(suspiciousWords("Cargo VIP 30 dias")).toEqual([]);
    expect(suspiciousWords("Nitrogênio líquido")).toEqual([]); // "nitro" só como palavra inteira
    expect(suspiciousWords("Conta de luz do servidor")).toEqual([]); // "conta" sozinha é comum
  });
});

describe("sinais de uso indevido", () => {
  it("cada sinal só aparece a partir do limite", () => {
    expect(storeSignals(report({ unconfirmedClaims7d: 2, undelivered: 2, refunds7d: 2, pixKeyChanges7d: 2, lowReviews30d: 2 }))).toEqual([]);
    const keys = storeSignals(report({ unconfirmedClaims7d: 3, undelivered: 3, refunds7d: 3, pixKeyChanges7d: 3, lowReviews30d: 3 })).map(
      (s) => s.key,
    );
    expect(keys).toEqual(["unconfirmed", "undelivered", "refunds", "pix", "reviews"]);
  });

  it("produto suspeito vira sinal com as palavras encontradas", () => {
    const signals = storeSignals(
      report({
        activeProducts: 2,
        products: [
          { id: "p2", name: "Nitro", priceCents: 100, flagged: ["nitro"] },
          { id: "p1", name: "VIP", priceCents: 100, flagged: [] },
        ],
      }),
    );
    expect(signals).toHaveLength(1);
    expect(signals[0]).toMatchObject({ key: "forbidden", value: 1, fingerprint: "p2" });
    expect(signals[0]!.text).toContain('"nitro"');
  });

  it("alerta uma vez; repete só se dobrar, se aparecer produto novo ou depois de 7 dias", () => {
    const now = new Date();
    const first = storeSignals(report({ unconfirmedClaims7d: 3 }));
    expect(signalsToAlert(first, {}, now)).toHaveLength(1);
    const state = nextAlertState(first, {}, first, now);

    expect(signalsToAlert(storeSignals(report({ unconfirmedClaims7d: 5 })), state, now)).toHaveLength(0);
    expect(signalsToAlert(storeSignals(report({ unconfirmedClaims7d: 6 })), state, now)).toHaveLength(1);
    expect(signalsToAlert(first, state, new Date(now.getTime() + 8 * DAY))).toHaveLength(1);

    const product = (ids: string[]) =>
      storeSignals(report({ products: ids.map((id) => ({ id, name: id, priceCents: 1, flagged: ["nitro"] })) }));
    const productState = nextAlertState(product(["a"]), {}, product(["a"]), now);
    expect(signalsToAlert(product(["a"]), productState, now)).toHaveLength(0);
    expect(signalsToAlert(product(["a", "b"]), productState, now)).toHaveLength(1);
  });

  it("sinal que sumiu é esquecido (volta a avisar se aparecer de novo)", () => {
    const now = new Date();
    const signals = storeSignals(report({ refunds7d: 4 }));
    const state = nextAlertState(signals, {}, signals, now);
    const cleared = nextAlertState([], state, [], now);
    expect(cleared).toEqual({});
    expect(signalsToAlert(signals, cleared, now)).toHaveLength(1);
  });

  it("alerta que não saiu (sem canal) não é marcado como enviado", () => {
    const signals = storeSignals(report({ refunds7d: 4 }));
    expect(nextAlertState(signals, {}, [], new Date())).toEqual({ refunds: undefined });
  });
});

describe("suspensão na licença", () => {
  const until = new Date(Date.now() + 30 * DAY).toISOString();
  const suspended = { kex: until, nyx: until, suspended: { reason: "Venda de contas", at: new Date().toISOString() }, updatedAt: "x" };

  it("vale mais que o plano em dia e bloqueia como a licença vencida", () => {
    const status = licenseStatus("kex", suspended, true);
    expect(status).toMatchObject({ state: "suspended", reason: "Venda de contas" });
    expect(licenseAllows(status)).toBe(false);
    expect(licenseStatus("nyx", suspended, true).state).toBe("suspended");
  });

  it("sem controle de licença (a loja do Kernyx), nunca suspende", () => {
    expect(licenseStatus("kex", suspended, false).state).toBe("free");
  });

  it("a equipe da loja vê o motivo e o que mudou", () => {
    const status = licenseStatus("kex", suspended, true);
    expect(licenseLine("kex", status)).toContain("não aceita pedidos novos");
    expect(licenseLine("kex", status)).toContain("Venda de contas");
    expect(licenseLine("nyx", licenseStatus("nyx", suspended, true))).toContain("só a verificação");
  });
});

describe("link de denúncia no pedido do comprador", () => {
  const url = "https://discord.gg/qVUznn8JqM";
  const shows = (status: string, now: Date, reportUrl: string | null = url) =>
    JSON.stringify(orderView(sampleOrder(status), { isOwner: true, color: 0, supportEnabled: true, reportUrl, now }).components.map((c) => c.toJSON())).includes(
      "Denuncie ao Kernyx",
    );
  // O pedido de exemplo foi pago (e o "Já paguei" clicado) em 07/10 às 12:00 UTC.
  const soon = new Date("2026-10-07T13:00:00Z");
  const later = new Date("2026-10-08T13:00:00Z");

  it("só aparece quando o problema persiste (mais de 24 horas) ou o pagamento foi recusado", () => {
    expect(shows("WAITING_PAYMENT", soon)).toBe(false); // a loja ainda pode confirmar
    expect(shows("WAITING_PAYMENT", later)).toBe(true);
    expect(shows("PAID", soon)).toBe(false);
    expect(shows("PAID", later)).toBe(true);
    expect(shows("FAILED", soon)).toBe(true);
    expect(shows("DELIVERED", later)).toBe(false);
  });

  it("não aparece sem o link (loja do Kernyx ou instalação própria)", () => {
    expect(shows("FAILED", later, null)).toBe(false);
  });
});
