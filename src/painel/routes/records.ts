// Registro da loja, sorteios e cópias do servidor (só administradores).
import { listAuditLogs } from "../../modules/audit/audit.service.js";
import { AUDIT_LABELS } from "../../modules/audit/audit.types.js";
import { listGiveaways } from "../../modules/giveaways/giveaway.service.js";
import { listServerBackups } from "../../modules/security/backup.service.js";
import type { LoggedContext } from "../context.js";
import { send } from "../respond.js";
import { layout } from "../views/layout.js";
import { auditBody, giveawaysBody } from "../views/records.js";
import { pageParam } from "./orders.js";
import { loadStore, storeFrame } from "./store-guard.js";

export async function auditPage(ctx: LoggedContext, storeId: string): Promise<void> {
  const store = await loadStore(ctx, storeId, { needed: "admin" });
  const p = ctx.url.searchParams;
  const type = p.get("tipo");
  const person = p.get("pessoa")?.trim();
  const page = pageParam(ctx.url);
  const { logs, hasNext } = await listAuditLogs(
    {
      type: type && type in AUDIT_LABELS ? type : undefined,
      actorId: person && /^(\d{17,20}|system|mercadopago)$/.test(person) ? person : undefined,
    },
    page,
    store.store.db,
  );
  send(
    ctx.res,
    200,
    layout({ title: `${store.store.name} · Registro`, ...storeFrame(store, "registro"), body: auditBody({ storeId, params: p, logs, page, hasNext, now: ctx.now }) }),
  );
}

export async function giveawaysPage(ctx: LoggedContext, storeId: string): Promise<void> {
  const store = await loadStore(ctx, storeId, { needed: "admin" });
  const [giveaways, backups] = await Promise.all([listGiveaways(store.store.db), listServerBackups(store.store.db)]);
  send(
    ctx.res,
    200,
    layout({ title: `${store.store.name} · Sorteios e cópias`, ...storeFrame(store, "sorteios"), body: giveawaysBody({ giveaways, backups, now: ctx.now }) }),
  );
}
