// Licenças dos clientes do Kernyx.
//
// A licença de cada bot (Kex = loja, Nyx = segurança) vem de uma compra CONFIRMADA na loja do
// próprio Kernyx: o plano entrega um cargo por 30 dias (RoleGrant) e esse cargo vale como licença.
// Renovar soma dias; reembolso tira; teste grátis é marcado pela central (npm run cliente).
// A central escreve o resultado nas configurações de cada loja; o bot do cliente só lê.
//
// Situações: em dia → tolerância de alguns dias depois de vencer (tudo funciona e a equipe é avisada)
// → vencida (a loja não cria pedidos novos; a Nyx mantém só a verificação, para não trancar o servidor).
// Suspensa: a equipe do Kernyx suspendeu a loja por uso indevido. Vale mais que o plano, sem tolerância,
// e tem o mesmo efeito da vencida (pedidos já feitos continuam; quem já pagou recebe).
import type { Settings } from "../settings/settings.definitions.js";

export type LicensedProduct = "kex" | "nyx";

/** Dias de tolerância depois do vencimento. */
const LICENSE_GRACE_DAYS = 3;
const DAY_MS = 86_400_000;

export type LicenseStatus =
  | { state: "free" } // bot sem controle de licença (a loja do próprio Kernyx ou instalação própria)
  | { state: "unchecked" } // a central ainda não escreveu nada: não bloqueia
  | { state: "active"; until: Date | null }
  | { state: "grace"; until: Date; graceUntil: Date }
  | { state: "expired"; until: Date | null }
  | { state: "suspended"; reason: string; since: Date | null };

export function licenseStatus(
  product: LicensedProduct,
  licenses: Settings["licenses"],
  enforced: boolean,
  now = new Date(),
): LicenseStatus {
  if (!enforced) return { state: "free" };
  if (!licenses.updatedAt) return { state: "unchecked" };
  if (licenses.suspended) {
    const since = new Date(licenses.suspended.at);
    return { state: "suspended", reason: licenses.suspended.reason, since: Number.isNaN(since.getTime()) ? null : since };
  }
  const value = licenses[product];
  if (value === undefined) return { state: "expired", until: null };
  if (value === null) return { state: "active", until: null };
  const until = new Date(value);
  if (Number.isNaN(until.getTime())) return { state: "expired", until: null };
  if (until > now) return { state: "active", until };
  const graceUntil = new Date(until.getTime() + LICENSE_GRACE_DAYS * DAY_MS);
  return graceUntil > now ? { state: "grace", until, graceUntil } : { state: "expired", until };
}

/** true quando o bot pode funcionar normalmente. */
export function licenseAllows(status: LicenseStatus): boolean {
  return status.state !== "expired" && status.state !== "suspended";
}

/**
 * Validade de um produto para um dono, a partir dos cargos dos planos (os vencidos também contam,
 * para mostrar desde quando venceu) e do teste grátis. undefined = nunca teve; null = sem prazo.
 */
export function combineLicense(
  grants: { expiresAt: Date | null; removedAt: Date | null }[],
  trialUntil: Date | null,
): Date | null | undefined {
  if (grants.some((g) => g.expiresAt === null && g.removedAt === null)) return null;
  const dates = [...grants.map((g) => g.expiresAt), trialUntil].filter((d): d is Date => d instanceof Date);
  if (dates.length === 0) return undefined;
  return new Date(Math.max(...dates.map((d) => d.getTime())));
}
