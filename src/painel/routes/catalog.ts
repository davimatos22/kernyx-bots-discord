// Catálogo: produtos, categorias, estoque (chaves mascaradas; "mostrar" só admin, registrado) e cupons.
import { NotFoundError } from "../../lib/errors.js";
import { AuditType } from "../../modules/audit/audit.types.js";
import { listCategories } from "../../modules/categories/category.service.js";
import { listCoupons } from "../../modules/coupons/coupon.service.js";
import {
  getAvailability,
  getCurrentProductFile,
  getProductIncludingArchived,
  listPanelProducts,
  listVariantCandidates,
  listVariants,
} from "../../modules/products/product.service.js";
import { readSettings } from "../../modules/settings/settings.service.js";
import { getStockSummary, listStockItems, listStockMovements } from "../../modules/stock/stock.service.js";
import { type LoggedContext, notFound, type StoreContext } from "../context.js";
import type { SafeHtml } from "../html.js";
import { send } from "../respond.js";
import { categoriesBody, couponsBody, productDetailBody, productsBody, stockBody } from "../views/catalog.js";
import { categoryEditors, couponActions, newCouponForm, newProductForm, productEditors, stockEditor } from "../views/editors.js";
import { layout } from "../views/layout.js";
import { loadStore, storeFrame, viewerOf } from "./store-guard.js";

/** Só admin edita, e nunca numa loja só para leitura (plano vencido ou suspensa). */
const canEdit = (store: StoreContext) => store.level === "admin" && !store.status.readOnly;

const notFoundIfMissing = (err: unknown): never => {
  if (err instanceof NotFoundError) throw notFound();
  throw err;
};

export async function productsPage(ctx: LoggedContext, storeId: string): Promise<void> {
  const store = await loadStore(ctx, storeId);
  const p = ctx.url.searchParams;
  const status = p.get("situacao");
  const db = store.store.db;
  const [products, categories] = await Promise.all([
    listPanelProducts(
      {
        search: p.get("busca")?.slice(0, 60),
        categoryId: p.get("categoria") ?? undefined,
        status: status === "active" || status === "inactive" || status === "archived" ? status : undefined,
      },
      db,
    ),
    listCategories(db),
  ]);
  const availability = await getAvailability(products, db);
  send(
    ctx.res,
    200,
    layout({
      title: `${store.store.name} · Produtos`,
      ...storeFrame(store, "produtos"),
      body: productsBody({
        storeId,
        params: p,
        products,
        availability,
        categories,
        now: ctx.now,
        isAdmin: store.level === "admin",
        newProductForm: canEdit(store) ? newProductForm(viewerOf(store), categories) : undefined,
      }),
    }),
  );
}

export async function productDetail(ctx: LoggedContext, storeId: string, productId: string): Promise<void> {
  const store = await loadStore(ctx, storeId);
  const db = store.store.db;
  const product = await getProductIncludingArchived(productId, db).catch(notFoundIfMissing);
  const [variants, stock] = await Promise.all([
    listVariants(product.id, false, db),
    product.archivedAt ? Promise.resolve({ mode: product.stockMode, available: 0, reserved: 0, sold: 0 }) : getStockSummary(product.id, db),
  ]);
  let editors: SafeHtml | undefined;
  if (canEdit(store) && !product.archivedAt) {
    const [categories, candidates, file, directory, settings] = await Promise.all([
      listCategories(db),
      product.variantOfId ? Promise.resolve([]) : listVariantCandidates(product.id, db),
      product.deliveryType === "FILE" ? getCurrentProductFile(product.id, db) : Promise.resolve(null),
      product.deliveryType === "ROLE" || product.active ? (ctx.deps.directory?.lookup(store.store) ?? Promise.resolve(null)) : Promise.resolve(null),
      readSettings(db),
    ]);
    editors = productEditors({
      viewer: viewerOf(store),
      product,
      categories,
      candidates,
      currentVariantIds: variants.map((v) => v.id),
      directory,
      reservedRoleIds: [settings.adminRoleId, settings.supportRoleId, settings.verifiedRoleId],
      hasFile: Boolean(file),
      now: ctx.now,
    });
  }
  send(
    ctx.res,
    200,
    layout({
      title: `${store.store.name} · ${product.name}`,
      ...storeFrame(store, "produtos"),
      body: productDetailBody({ storeId, product, variants, stock, now: ctx.now, isAdmin: store.level === "admin", editor: editors }),
    }),
  );
}

async function renderStock(ctx: LoggedContext, storeId: string, productId: string, revealed: boolean): Promise<void> {
  const store = await loadStore(ctx, storeId, { needed: "admin", fresh: revealed });
  const db = store.store.db;
  const product = await getProductIncludingArchived(productId, db).catch(notFoundIfMissing);
  if (product.archivedAt) throw notFound();
  const [stock, items, movements] = await Promise.all([getStockSummary(product.id, db), listStockItems(product.id, db), listStockMovements(product.id, db)]);
  if (revealed) {
    // Ver as chaves é registrado no histórico da loja (quem e quando), como pede a segurança.
    await db.auditLog.create({
      data: {
        type: AuditType.StockKeysRevealed,
        actorId: ctx.session.discordUserId,
        targetType: "product",
        targetId: product.id,
        data: { summary: `Chaves de "${product.name}" mostradas no painel por <@${ctx.session.discordUserId}>.`, via: "painel" },
      },
    });
  }
  send(
    ctx.res,
    200,
    layout({
      title: `${store.store.name} · Estoque`,
      ...storeFrame(store, "produtos"),
      body: stockBody({ storeId, csrf: ctx.csrf, product, stock, items, revealed, movements, now: ctx.now, editor: canEdit(store) ? stockEditor(viewerOf(store), product) : undefined }),
    }),
  );
}

export const stockPage = (ctx: LoggedContext, storeId: string, productId: string) => renderStock(ctx, storeId, productId, false);
export const stockReveal = (ctx: LoggedContext, storeId: string, productId: string) => renderStock(ctx, storeId, productId, true);

export async function couponsPage(ctx: LoggedContext, storeId: string): Promise<void> {
  const store = await loadStore(ctx, storeId, { needed: "admin" });
  const coupons = await listCoupons(store.store.db, 200);
  send(
    ctx.res,
    200,
    layout({
      title: `${store.store.name} · Cupons`,
      ...storeFrame(store, "cupons"),
      body: couponsBody({
        storeId,
        coupons,
        now: ctx.now,
        editor: canEdit(store) ? (c) => couponActions(viewerOf(store), c) : undefined,
        newCouponForm: canEdit(store) ? newCouponForm(viewerOf(store)) : undefined,
      }),
    }),
  );
}

export async function categoriesPage(ctx: LoggedContext, storeId: string): Promise<void> {
  const store = await loadStore(ctx, storeId, { needed: "admin" });
  const [categories, used] = await Promise.all([
    listCategories(store.store.db),
    // Com produto removido também conta: o bot não apaga categoria com produto nenhum ligado.
    store.store.db.product.groupBy({ by: ["categoryId"], _count: { _all: true } }),
  ]);
  const withProducts = new Set(used.flatMap((u) => (u.categoryId ? [u.categoryId] : [])));
  send(
    ctx.res,
    200,
    layout({
      title: `${store.store.name} · Categorias`,
      ...storeFrame(store, "produtos"),
      body: categoriesBody({ storeId, categories, editors: canEdit(store) ? categoryEditors(viewerOf(store), categories, withProducts) : undefined }),
    }),
  );
}
