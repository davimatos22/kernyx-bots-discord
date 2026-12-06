// Segurança do servidor (Nyx), só admin e só em loja com a Nyx: moderação recente, números da verificação
// e as configurações (cada mudança vira um comando executado pela Nyx).
import { AuditType } from "../../modules/audit/audit.types.js";
import { listRecentModActions } from "../../modules/moderation/moderation.service.js";
import { readSettings } from "../../modules/settings/settings.service.js";
import { type LoggedContext, notFound } from "../context.js";
import { send } from "../respond.js";
import { layout } from "../views/layout.js";
import { securityBody, type VerifyCounts } from "../views/security.js";
import { loadStore, storeFrame, viewerOf } from "./store-guard.js";

const DAY_MS = 86_400_000;
const VERIFY_TYPES: Record<string, keyof VerifyCounts> = {
  [AuditType.VerifyPassed]: "passed",
  [AuditType.VerifyFailed]: "failed",
  [AuditType.VerifyBlocked]: "blocked",
  [AuditType.VerifyLocked]: "locked",
};

export async function securityPage(ctx: LoggedContext, storeId: string): Promise<void> {
  const store = await loadStore(ctx, storeId, { needed: "admin" });
  if (!store.store.modules.includes("seguranca")) throw notFound();
  const db = store.store.db;
  const readOnly = store.status.readOnly;
  const [settings, actions, groups, directory] = await Promise.all([
    readSettings(db),
    listRecentModActions(db, 50),
    db.auditLog.groupBy({
      by: ["type"],
      where: { type: { in: Object.keys(VERIFY_TYPES) }, createdAt: { gte: new Date(ctx.now.getTime() - 7 * DAY_MS) } },
      _count: { _all: true },
    }),
    readOnly ? Promise.resolve(null) : (ctx.deps.directory?.lookup(store.store) ?? Promise.resolve(null)),
  ]);
  const verify7d: VerifyCounts = { passed: 0, failed: 0, blocked: 0, locked: 0 };
  for (const g of groups) {
    const key = VERIFY_TYPES[g.type];
    if (key) verify7d[key] = g._count._all;
  }
  send(
    ctx.res,
    200,
    layout({
      title: `${store.store.name} · Segurança`,
      ...storeFrame(store, "seguranca"),
      body: securityBody({ viewer: readOnly ? null : viewerOf(store, "nyx"), settings, directory, actions, verify7d, now: ctx.now }),
    }),
  );
}
