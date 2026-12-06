// Central do Kernyx: ficha de uma loja de cliente para conferir denúncias e sinais de uso indevido.
// Só lê o banco da loja (nada é alterado). Os sinais servem para a equipe olhar com atenção:
// não são prova de golpe e nunca suspendem nada sozinhos.
import type { PrismaClient } from "../../generated/prisma/client.js";
import { prisma } from "../../database/client.js";
import { AuditType } from "../audit/audit.types.js";

const HOUR_MS = 3_600_000;
const DAY_MS = 24 * HOUR_MS;

/**
 * Palavras que costumam aparecer em produtos proibidos pela política de uso aceitável (contas, Nitro
 * revendido, trapaças, dados pessoais). Comparadas sem acento e como palavra inteira.
 */
const SUSPICIOUS_PRODUCT_WORDS = [
  "nitro",
  "contas",
  "conta full",
  "full acesso",
  "login e senha",
  "cheat",
  "cheats",
  "hack",
  "hacks",
  "aimbot",
  "wallhack",
  "spoofer",
  "injector",
  "exploit",
  "checker",
  "cpf",
  "consulta",
  "consultas",
  "dados pessoais",
  "cartao",
  "cartoes",
  "cc full",
  "gift card",
  // Proibidos a menores (ECA Digital, Decreto 12.880/2026) e pelo Mercado Pago.
  "rifa",
  "rifas",
  "aposta",
  "apostas",
  "loteria",
  "caixa misteriosa",
  "loot box",
  "lootbox",
  "vape",
  "pod descartavel",
  "cigarro",
  "conteudo adulto",
  "nsfw",
] as const;

function normalize(text: string): string {
  return text
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase();
}

/** Palavras suspeitas encontradas num texto (nome e descrição do produto). */
export function suspiciousWords(text: string): string[] {
  const value = ` ${normalize(text).replace(/[^a-z0-9]+/g, " ")} `;
  return SUSPICIOUS_PRODUCT_WORDS.filter((word) => value.includes(` ${word} `));
}

interface StoreReportProduct {
  id: string;
  name: string;
  priceCents: number;
  flagged: string[];
}

export interface StoreReport {
  generatedAt: Date;
  /** Produtos à venda (até 50, os suspeitos primeiro). */
  products: StoreReportProduct[];
  activeProducts: number;
  sales30d: { count: number; totalCents: number };
  /** Pagos há mais de 48 horas e ainda não entregues. */
  undelivered: number;
  /** "Já paguei" que a loja não confirmou (recusados ou vencidos) nos últimos 7 dias. */
  unconfirmedClaims7d: number;
  refunds7d: number;
  pixKeyChanges7d: number;
  /** Avaliações com nota 1 ou 2 nos últimos 30 dias (contando as ocultadas pela loja). */
  lowReviews30d: number;
  /** Média das avaliações visíveis (como a loja mostra). */
  rating: { average: number | null; count: number };
  openTickets: number;
  lastOrderAt: Date | null;
}

/** Monta a ficha a partir do banco da loja do cliente. */
export async function buildStoreReport(db: PrismaClient, now = new Date()): Promise<StoreReport> {
  const days = (n: number) => new Date(now.getTime() - n * DAY_MS);
  const [products, activeProducts, sales, undelivered, unconfirmed, refunds, pixChanges, lowReviews, rating, openTickets, lastOrder] =
    await Promise.all([
      db.product.findMany({
        where: { active: true, archivedAt: null },
        select: { id: true, name: true, description: true, priceCents: true },
        orderBy: { updatedAt: "desc" },
        take: 200,
      }),
      db.product.count({ where: { active: true, archivedAt: null } }),
      db.order.aggregate({
        where: { status: { in: ["PAID", "DELIVERED"] }, paidAt: { gte: days(30) } },
        _count: { _all: true },
        _sum: { totalCents: true },
      }),
      db.order.count({ where: { status: "PAID", paidAt: { lte: new Date(now.getTime() - 48 * HOUR_MS) } } }),
      db.order.count({ where: { status: "FAILED", paymentClaimedAt: { not: null }, updatedAt: { gte: days(7) } } }),
      db.order.count({ where: { refundedAt: { gte: days(7) } } }),
      db.auditLog.count({ where: { type: AuditType.PixKeyChanged, createdAt: { gte: days(7) } } }),
      db.review.count({ where: { rating: { lte: 2 }, createdAt: { gte: days(30) } } }),
      db.review.aggregate({ where: { hidden: false }, _avg: { rating: true }, _count: { _all: true } }),
      db.ticket.count({ where: { status: "OPEN" } }),
      db.order.findFirst({ orderBy: { createdAt: "desc" }, select: { createdAt: true } }),
    ]);

  const checked = products.map((p) => ({
    id: p.id,
    name: p.name,
    priceCents: p.priceCents,
    flagged: suspiciousWords(`${p.name} ${p.description ?? ""}`),
  }));
  checked.sort((a, b) => Number(b.flagged.length > 0) - Number(a.flagged.length > 0));

  return {
    generatedAt: now,
    products: checked.slice(0, 50),
    activeProducts,
    sales30d: { count: sales._count._all, totalCents: sales._sum.totalCents ?? 0 },
    undelivered,
    unconfirmedClaims7d: unconfirmed,
    refunds7d: refunds,
    pixKeyChanges7d: pixChanges,
    lowReviews30d: lowReviews,
    rating: { average: rating._avg.rating, count: rating._count._all },
    openTickets,
    lastOrderAt: lastOrder?.createdAt ?? null,
  };
}

// ---------------------------------------------------------------------
// Sinais (alertas para a equipe do Kernyx)
// ---------------------------------------------------------------------

type StoreSignalKey = "forbidden" | "undelivered" | "unconfirmed" | "refunds" | "pix" | "reviews";

export interface StoreSignal {
  key: StoreSignalKey;
  /** Texto curto para a equipe. */
  text: string;
  value: number;
  /** Identifica o que foi visto (no "forbidden", os produtos), para não repetir o mesmo alerta. */
  fingerprint: string;
}

/** A partir de quantos casos cada sinal aparece. */
const STORE_SIGNAL_THRESHOLDS: Record<Exclude<StoreSignalKey, "forbidden">, number> = {
  undelivered: 3,
  unconfirmed: 3,
  refunds: 3,
  pix: 3,
  reviews: 3,
};

export function storeSignals(report: StoreReport): StoreSignal[] {
  const signals: StoreSignal[] = [];
  const flagged = report.products.filter((p) => p.flagged.length > 0);
  if (flagged.length > 0) {
    const words = [...new Set(flagged.flatMap((p) => p.flagged))].slice(0, 6).map((w) => `"${w}"`);
    signals.push({
      key: "forbidden",
      text: `${flagged.length} produto(s) à venda com palavras de itens proibidos (${words.join(", ")})`,
      value: flagged.length,
      fingerprint: flagged
        .map((p) => p.id)
        .sort()
        .join(","),
    });
  }
  const counts: [Exclude<StoreSignalKey, "forbidden">, number, string][] = [
    ["unconfirmed", report.unconfirmedClaims7d, `${report.unconfirmedClaims7d} "Já paguei" não confirmados pela loja em 7 dias`],
    ["undelivered", report.undelivered, `${report.undelivered} pedido(s) pago(s) há mais de 48 horas sem entrega`],
    ["refunds", report.refunds7d, `${report.refunds7d} reembolso(s) em 7 dias`],
    ["pix", report.pixKeyChanges7d, `chave PIX trocada ${report.pixKeyChanges7d} vezes em 7 dias`],
    ["reviews", report.lowReviews30d, `${report.lowReviews30d} avaliação(ões) com nota 1 ou 2 em 30 dias`],
  ];
  for (const [key, value, text] of counts) {
    if (value >= STORE_SIGNAL_THRESHOLDS[key]) signals.push({ key, text, value, fingerprint: String(value) });
  }
  return signals;
}

/** O que já foi avisado de cada loja: sinal → { valor, marca, quando }. */
type StoreAlertState = Partial<Record<StoreSignalKey, { value: number; fingerprint: string; at: string }>>;

const REALERT_MS = 7 * DAY_MS;

/**
 * Sinais que merecem um alerta agora: novos, que dobraram (ou, nos produtos, com produto novo)
 * ou que continuam depois de 7 dias do último alerta.
 */
export function signalsToAlert(signals: StoreSignal[], previous: StoreAlertState, now = new Date()): StoreSignal[] {
  return signals.filter((signal) => {
    const last = previous[signal.key];
    if (!last) return true;
    if (now.getTime() - new Date(last.at).getTime() > REALERT_MS) return true;
    if (signal.key === "forbidden") {
      const before = new Set(last.fingerprint.split(","));
      return signal.fingerprint.split(",").some((id) => !before.has(id));
    }
    return signal.value >= last.value * 2;
  });
}

/** Novo estado: guarda os alertados agora, mantém os que continuam e esquece os que sumiram. */
export function nextAlertState(signals: StoreSignal[], previous: StoreAlertState, alerted: StoreSignal[], now = new Date()): StoreAlertState {
  const state: StoreAlertState = {};
  for (const signal of signals) {
    const sent = alerted.some((a) => a.key === signal.key);
    state[signal.key] = sent ? { value: signal.value, fingerprint: signal.fingerprint, at: now.toISOString() } : previous[signal.key];
  }
  return state;
}

const ALERT_PREFIX = "store-alerts:";

export async function readStoreAlertState(tenantId: string): Promise<StoreAlertState> {
  const row = await prisma.setting.findUnique({ where: { key: `${ALERT_PREFIX}${tenantId}` } });
  return row && typeof row.value === "object" && row.value !== null ? (row.value as StoreAlertState) : {};
}

export async function writeStoreAlertState(tenantId: string, state: StoreAlertState): Promise<void> {
  const value = JSON.parse(JSON.stringify(state)) as object;
  await prisma.setting.upsert({
    where: { key: `${ALERT_PREFIX}${tenantId}` },
    create: { key: `${ALERT_PREFIX}${tenantId}`, value, updatedBy: "kernyx" },
    update: { value, updatedBy: "kernyx" },
  });
}
