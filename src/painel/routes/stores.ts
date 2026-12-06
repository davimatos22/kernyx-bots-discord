// Escolha da loja e visão geral.
import { getStoreStats, isStatsPeriod } from "../../modules/stats/stats.service.js";
import { AccessUnavailableError, BotNotInGuildError } from "../access.js";
import type { LoggedContext } from "../context.js";
import { send } from "../respond.js";
import { listPainelStores } from "../stores.js";
import { layout } from "../views/layout.js";
import { overviewBody } from "../views/overview.js";
import { type StoreChoice, storesPage } from "../views/pages.js";
import { loadStore, storeFrame, userBox } from "./store-guard.js";

export async function storeList(ctx: LoggedContext): Promise<void> {
  const stores = listPainelStores();
  const choices: StoreChoice[] = await Promise.all(
    stores.map(async (store) => {
      let level: StoreChoice["level"];
      try {
        level = await ctx.deps.access.levelFor(ctx.session.discordUserId, store);
      } catch (err) {
        if (!(err instanceof AccessUnavailableError)) throw err;
        level = err instanceof BotNotInGuildError ? "sem-bot" : "indisponivel";
      }
      return { id: store.id, name: store.name, modules: store.modules, level };
    }),
  );
  const operator = ctx.deps.central && ctx.deps.config.operators.includes(ctx.session.discordUserId);
  send(ctx.res, 200, storesPage({ user: userBox(ctx), stores: choices, operator }));
}

export async function overview(ctx: LoggedContext, storeId: string): Promise<void> {
  const store = await loadStore(ctx, storeId);
  const requested = ctx.url.searchParams.get("periodo") ?? "7d";
  const period = isStatsPeriod(requested) ? requested : "7d";
  const [stats, recent] = await Promise.all([
    getStoreStats(period, ctx.now, store.store.db),
    store.store.modules.includes("loja")
      ? store.store.db.order.findMany({
          orderBy: { createdAt: "desc" },
          take: 6,
          select: { id: true, code: true, status: true, totalCents: true, createdAt: true, user: { select: { username: true } } },
        })
      : Promise.resolve([]),
  ]);
  send(
    ctx.res,
    200,
    layout({
      title: `${store.store.name} · Visão geral`,
      ...storeFrame(store, "visao"),
      body: overviewBody({ storeId: store.store.id, stats, status: store.status, modules: store.store.modules, now: ctx.now, recent }),
    }),
  );
}
