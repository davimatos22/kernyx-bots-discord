// Situação de uma loja no painel: licença (loja vencida ou suspensa fica só para leitura, com o aviso no
// topo, como o bot avisa), se os bots estão dando sinal de vida e as pendências do menu.
import { KERNYX_SUPPORT_URL } from "../config/constants.js";
import { licenseStatus, type LicensedProduct, type LicenseStatus } from "../modules/licenses/license.js";
import type { Settings } from "../modules/settings/settings.definitions.js";
import { readSettings } from "../modules/settings/settings.service.js";
import { isStale, latestPerProduct, readHeartbeats } from "../modules/tenants/heartbeat.js";
import { formatDate, formatDateTime } from "./format.js";
import type { PainelStore } from "./stores.js";

export interface StoreNotice {
  kind: "info" | "warning" | "danger";
  text: string;
  /** Ação ao lado do aviso (ex.: "Renovar", que leva à loja do Kernyx). */
  action?: { href: string; label: string };
}

export interface StoreStatus {
  settings: Settings;
  /** Loja vencida ou suspensa: dá para ver tudo, mas nenhuma ação é aceita. */
  readOnly: boolean;
  notices: StoreNotice[];
  licenses: { product: LicensedProduct; status: LicenseStatus }[];
  bots: { product: "kex" | "nyx"; online: boolean; lastAt: Date }[];
  /** Pendências do menu: pedidos para conferir ou entregar e tickets abertos (só com a loja). */
  counts: { orders: number; tickets: number };
  /** Linha do plano no pé do menu (null na loja oficial, que não tem plano). */
  plan: string | null;
}

const NAMES: Record<LicensedProduct, string> = { kex: "Kex", nyx: "Nyx" };
const DAY_MS = 86_400_000;
const RENEW = { href: KERNYX_SUPPORT_URL, label: "Renovar" };

function productsOf(store: PainelStore): LicensedProduct[] {
  return [store.modules.includes("loja") ? "kex" : null, store.modules.includes("seguranca") ? "nyx" : null].filter(
    (p): p is LicensedProduct => p !== null,
  );
}

/** Texto do aviso de licença (o mesmo sentido das mensagens do bot, sem as marcações do Discord). */
function licenseNotice(product: LicensedProduct, status: LicenseStatus, now = new Date()): StoreNotice | null {
  switch (status.state) {
    case "free":
    case "unchecked":
      return null;
    case "active": {
      if (!status.until) return null;
      const days = Math.ceil((status.until.getTime() - now.getTime()) / DAY_MS);
      if (days > 7) return null;
      return {
        kind: "warning",
        text:
          product === "kex"
            ? `O plano do Kex vence ${days <= 1 ? "amanhã" : `em ${days} dias`}. Depois disso a loja para de aceitar pedidos.`
            : `O plano da Nyx vence ${days <= 1 ? "amanhã" : `em ${days} dias`}. Depois disso só a verificação continua ligada.`,
        action: RENEW,
      };
    }
    case "grace":
      return {
        kind: "warning",
        text: `O plano ${product === "kex" ? "do Kex" : "da Nyx"} venceu em ${formatDate(status.until)}. Tudo funciona até ${formatDateTime(status.graceUntil)}: renove para não parar.`,
        action: RENEW,
      };
    case "expired":
      return {
        kind: "danger",
        text:
          product === "kex"
            ? "O plano do Kex venceu: a loja não aceita pedidos novos e o painel fica só para leitura."
            : "O plano da Nyx venceu: só a verificação continua ligada.",
        action: RENEW,
      };
    case "suspended":
      return {
        kind: "danger",
        text: `O Kernyx suspendeu ${product === "kex" ? "a loja" : "a Nyx"}${status.since ? ` em ${formatDate(status.since)}` : ""}. O painel fica só para leitura. Motivo: ${status.reason}`,
      };
  }
}

/** "Plano Kex em dia até 20/11", "Plano Kex vencido"... (null sem plano). */
function planLine(licenses: StoreStatus["licenses"]): string | null {
  const main = licenses[0];
  if (!main) return null;
  const name = `Plano ${NAMES[main.product]}`;
  switch (main.status.state) {
    case "free":
      return null;
    case "unchecked":
      return `${name}: ainda não conferido`;
    case "active":
      return main.status.until ? `${name} em dia até ${formatDate(main.status.until).slice(0, 5)}` : `${name} sem prazo`;
    case "grace":
      return `${name} venceu (em tolerância)`;
    case "expired":
      return `${name} vencido`;
    case "suspended":
      return "Loja suspensa";
  }
}

export async function storeStatus(store: PainelStore, now = new Date()): Promise<StoreStatus> {
  const shop = store.modules.includes("loja");
  const [settings, beats, orders, tickets] = await Promise.all([
    readSettings(store.db),
    readHeartbeats(store.db),
    shop ? store.db.order.count({ where: { status: { in: ["WAITING_PAYMENT", "PAID"] } } }) : Promise.resolve(0),
    shop ? store.db.ticket.count({ where: { status: "OPEN" } }) : Promise.resolve(0),
  ]);
  // A central não tem licença; as lojas dos clientes sempre cobram (como LICENSE_ENFORCED nos bots delas).
  const enforced = !store.central;
  const licenses = productsOf(store).map((product) => ({ product, status: licenseStatus(product, settings.licenses, enforced, now) }));
  const main = licenses[0];
  const readOnly = licenses.some((l) => l.status.state === "suspended") || main?.status.state === "expired";
  const notices = licenses.map((l) => licenseNotice(l.product, l.status, now)).filter((n): n is StoreNotice => n !== null);
  const bots = latestPerProduct(beats).map((b) => ({ product: b.product, online: !isStale(b, now), lastAt: b.at }));
  return { settings, readOnly, notices, licenses, bots, counts: { orders, tickets }, plan: planLine(licenses) };
}
