// Catálogo no painel: produtos, categorias, estoque e cupons. O conteúdo entregue (texto, link, arquivo)
// nunca aparece; as chaves do estoque aparecem mascaradas, e "mostrar" é só do admin e fica registrado.
import type { Category, Coupon, Product } from "../../generated/prisma/client.js";
import { describeCoupon } from "../../modules/coupons/coupon.rules.js";
import type { ProductWithCategory } from "../../modules/products/product.service.js";
import { formatBRL, formatDateTime } from "../format.js";
import { html, type SafeHtml } from "../html.js";
import { DELIVERY, STOCK_MODE } from "../labels.js";
import { dataTable, emptyState, filters, hiddenCsrf, kpis, kv, pageHead, panel, status, when } from "./components.js";
import { icon } from "./icons.js";

/** Chave reconhecível sem aparecer: curta mostra menos ("AB…45"), longa "ABCD…WXYZ". */
export function maskSecret(value: string): string {
  const clean = value.trim();
  if (clean.length <= 8) return "•".repeat(Math.max(4, clean.length));
  if (clean.length <= 12) return `${clean.slice(0, 2)}…${clean.slice(-2)}`;
  return `${clean.slice(0, 4)}…${clean.slice(-4)}`;
}

function productStatus(p: Product): SafeHtml {
  if (p.archivedAt) return status("Removido", "off");
  return p.active ? status("À venda", "ok") : status("Parado", "warn");
}

function priceText(p: Product, now: Date): SafeHtml {
  const promo = p.promoPriceCents !== null && p.promoEndsAt && p.promoEndsAt > now;
  return promo
    ? html`<span class="num"><s class="faint">${formatBRL(p.priceCents)}</s> <strong>${formatBRL(p.promoPriceCents!)}</strong></span>`
    : html`<span class="num">${formatBRL(p.priceCents)}</span>`;
}

export function productsBody(input: {
  storeId: string;
  params: URLSearchParams;
  products: ProductWithCategory[];
  availability: Map<string, number | null>;
  categories: (Category & { productCount: number })[];
  now: Date;
  isAdmin: boolean;
  newProductForm?: SafeHtml;
}): SafeHtml {
  const p = input.params;
  const base = `/loja/${input.storeId}/produtos`;
  const filtered = Boolean(p.get("busca") || p.get("categoria") || p.get("situacao"));
  const available = (prod: Product) => {
    if (!input.availability.has(prod.id)) return html`<span class="faint">—</span>`;
    const value = input.availability.get(prod.id);
    if (value === null || value === undefined) return html`<span class="faint">ilimitado</span>`;
    return value <= 3 ? html`<span class="low">${String(value)}</span>` : String(value);
  };
  return html`${pageHead({
    title: "Produtos",
    aside: input.isAdmin
      ? html`<div class="actions"><a class="btn" href="/loja/${input.storeId}/categorias">Categorias</a>${
          input.newProductForm ? html`<a class="btn btn-primary" href="#novo-produto">${icon("plus")}Novo produto</a>` : ""
        }</div>`
      : null,
  })}
${filters(
  base,
  html`<div class="field"><label for="f-busca">Buscar</label><input id="f-busca" type="search" name="busca" value="${p.get("busca") ?? ""}" placeholder="nome do produto"></div>
  <div class="field"><label for="f-cat">Categoria</label><select id="f-cat" name="categoria"><option value="">Todas</option>${input.categories.map(
    (c) => html`<option value="${c.id}"${p.get("categoria") === c.id ? html` selected` : ""}>${c.name}</option>`,
  )}</select></div>
  <div class="field"><label for="f-sit">Situação</label><select id="f-sit" name="situacao">${[
    ["", "À venda e parados"],
    ["active", "Só à venda"],
    ["inactive", "Só parados"],
    ["archived", "Removidos"],
  ].map(([v, l]) => html`<option value="${v}"${(p.get("situacao") ?? "") === v ? html` selected` : ""}>${l}</option>`)}</select></div>`,
  filtered ? base : undefined,
)}
${panel(
  null,
  input.products.length
    ? dataTable(
        [
          { label: "Produto", role: "main" },
          { label: "Categoria", role: "sub" },
          { label: "Preço", num: true, role: "end" },
          { label: "Entrega" },
          { label: "Disponível", num: true },
          { label: "Situação", role: "end2" },
        ],
        input.products.map((prod) => [
          html`<a class="cell-name" href="/loja/${input.storeId}/produto/${prod.id}">${prod.name}</a>${prod.variantOfId ? html` <span class="faint small">variação</span>` : ""}`,
          prod.category?.name ?? html`<span class="faint">sem categoria</span>`,
          priceText(prod, input.now),
          DELIVERY[prod.deliveryType],
          available(prod),
          productStatus(prod),
        ]),
      )
    : emptyState(filtered ? "Nenhum produto com esses filtros." : "Nenhum produto ainda.", filtered ? {} : { mascot: "kex" }),
  { flush: true },
)}
${input.newProductForm ?? ""}`;
}

export function categoriesBody(input: { storeId: string; categories: (Category & { productCount: number })[]; editors?: SafeHtml }): SafeHtml {
  return html`${pageHead({ back: { href: `/loja/${input.storeId}/produtos`, label: "Produtos" }, title: "Categorias" })}
${
  input.editors ??
  panel(
    null,
    input.categories.length
      ? dataTable(
          [{ label: "Categoria", role: "main" }, { label: "Produtos", num: true, role: "end" }, { label: "Na loja", role: "end2" }],
          input.categories.map((c) => [c.name, String(c.productCount), c.active ? status("Visível", "ok") : status("Escondida", "off")]),
        )
      : emptyState("Nenhuma categoria ainda."),
    { flush: true },
  )
}`;
}

export function productDetailBody(input: {
  storeId: string;
  product: ProductWithCategory;
  variants: Product[];
  stock: { mode: string; available: number | null; reserved: number; sold: number };
  now: Date;
  isAdmin: boolean;
  editor?: SafeHtml;
}): SafeHtml {
  const p = input.product;
  const base = `/loja/${input.storeId}`;
  const promo = p.promoPriceCents !== null && p.promoEndsAt && p.promoEndsAt > input.now;
  return html`${pageHead({ back: { href: `${base}/produtos`, label: "Produtos" }, title: p.name, aside: html`<div class="bots">${productStatus(p)}</div>` })}
${kpis([
  {
    label: "Preço",
    value: formatBRL(promo ? p.promoPriceCents! : p.priceCents),
    sub: promo ? `promoção até ${formatDateTime(p.promoEndsAt)} · normal ${formatBRL(p.priceCents)}` : (p.category?.name ?? "sem categoria"),
  },
  { label: "Disponível", value: input.stock.available === null ? "Ilimitado" : String(input.stock.available), sub: p.stockMode === "UNLIMITED" ? null : STOCK_MODE[p.stockMode] },
  { label: "Reservado", value: String(input.stock.reserved), sub: "em pedidos abertos" },
  { label: "Vendido", value: String(input.stock.sold), sub: "unidades" },
])}
<div class="cols">
${panel(
  "Produto",
  kv([
    ["Categoria", p.category?.name ?? html`<span class="faint">sem categoria</span>`],
    ["Entrega", html`${DELIVERY[p.deliveryType]}${p.deliveryType === "ROLE" ? html` <span class="faint">· ${p.roleDays ? `${p.roleDays} dias` : "para sempre"}</span>` : ""}`],
    ["O que o cliente recebe", p.deliveryContent || p.deliveryType === "FILE" || p.deliveryType === "KEY" ? html`<span class="faint">definido (fica escondido no painel)</span>` : html`<span class="faint">—</span>`],
    ["Descrição", p.description ?? html`<span class="faint">—</span>`],
    ["Foto", p.imageUrl ? html`<img class="product-photo" src="${p.imageUrl}" alt="" width="120" height="120" loading="lazy">` : null],
  ]),
)}
<div class="stack">
${
  input.variants.length
    ? panel(
        "Variações",
        dataTable(
          [{ label: "Opção", role: "main" }, { label: "Preço", num: true, role: "end" }, { label: "Situação", role: "end2" }],
          input.variants.map((v) => [html`<a class="cell-name" href="${base}/produto/${v.id}">${v.name}</a>`, formatBRL(v.priceCents), productStatus(v)]),
        ),
        { flush: true },
      )
    : ""
}
${
  input.isAdmin && !p.archivedAt
    ? panel(
        "Estoque",
        html`<p class="note">${STOCK_MODE[p.stockMode]}. ${p.stockMode === "ITEMS" ? "Chaves e histórico" : "Ajustes e histórico"} na página do estoque.</p><p class="spaced"><a class="btn" href="${base}/estoque/${p.id}">Ver estoque</a></p>`,
      )
    : ""
}
</div>
</div>
${input.editor ?? ""}`;
}

interface StockItemRow {
  id: string;
  content: string;
  status: string;
  createdAt: Date;
  soldAt: Date | null;
}

const ITEM_STATUS: Record<string, [string, "ok" | "warn" | "off"]> = {
  AVAILABLE: ["Disponível", "ok"],
  RESERVED: ["Reservada", "warn"],
  SOLD: ["Vendida", "off"],
};

const MOVEMENT: Record<string, string> = { RESTOCK: "Entrada", ADJUST: "Ajuste", RESERVE: "Reserva", RELEASE: "Devolução", SALE: "Venda" };

export function stockBody(input: {
  storeId: string;
  csrf: string;
  product: Product;
  stock: { mode: string; available: number | null; reserved: number; sold: number };
  items: StockItemRow[];
  revealed: boolean;
  movements: { type: string; quantity: number; reason: string | null; actorId: string | null; createdAt: Date }[];
  editor?: SafeHtml;
  now?: Date;
}): SafeHtml {
  const p = input.product;
  const now = input.now ?? new Date();
  return html`${pageHead({ back: { href: `/loja/${input.storeId}/produto/${p.id}`, label: p.name }, title: "Estoque", aside: html`<span class="status">${STOCK_MODE[p.stockMode]}</span>` })}
${kpis([
  { label: "Disponível", value: input.stock.available === null ? "Ilimitado" : String(input.stock.available) },
  { label: "Reservado em pedidos", value: String(input.stock.reserved) },
  { label: "Vendido", value: String(input.stock.sold) },
])}
${input.editor ?? ""}
${
  p.stockMode === "ITEMS"
    ? panel(
        "Chaves e códigos",
        input.items.length
          ? html`${dataTable(
              [{ label: "Chave", role: "main" }, { label: "Situação", role: "end" }, { label: "Adicionada", num: true, role: "sub" }, { label: "Vendida", num: true }],
              input.items.map((i) => [
                html`<span class="mono">${input.revealed ? i.content : maskSecret(i.content)}</span>`,
                status(ITEM_STATUS[i.status]?.[0] ?? i.status, ITEM_STATUS[i.status]?.[1] ?? "muted"),
                when(i.createdAt, now),
                when(i.soldAt, now),
              ]),
            )}<div class="panel-foot">${
              input.revealed
                ? html`<div class="banner banner-warning">${icon("alert")}<span>As chaves estão à mostra nesta página. Feche-a quando terminar. Quem viu e quando ficou registrado.</span></div>`
                : html`<form method="post" action="/loja/${input.storeId}/estoque/${p.id}/mostrar" data-confirm="Mostrar as chaves? Isso fica registrado.">${hiddenCsrf(input.csrf)}<button class="btn" type="submit">${icon("key")}Mostrar as chaves</button></form><p class="help">Fica registrado quem viu e quando.</p>`
            }</div>`
          : emptyState("Nenhuma chave cadastrada."),
        { meta: `${input.items.length} mostradas (até 200)`, flush: true },
      )
    : ""
}
${panel(
  "Histórico do estoque",
  input.movements.length
    ? dataTable(
        [{ label: "Quando", role: "sub" }, { label: "Movimento", role: "main" }, { label: "Quantidade", num: true, role: "end" }, { label: "Motivo" }],
        input.movements.map((m) => [when(m.createdAt, now), MOVEMENT[m.type] ?? m.type, String(m.quantity), m.reason ?? html`<span class="faint">—</span>`]),
      )
    : emptyState("Nenhum movimento registrado."),
  { flush: true },
)}`;
}

export function couponsBody(input: { storeId: string; coupons: Coupon[]; now: Date; editor?: (c: Coupon) => SafeHtml; newCouponForm?: SafeHtml }): SafeHtml {
  return html`${pageHead({ title: "Cupons", aside: input.newCouponForm ? html`<a class="btn btn-primary" href="#novo-cupom">${icon("plus")}Novo cupom</a>` : null })}
${panel(
  null,
  input.coupons.length
    ? dataTable(
        [
          { label: "Código", role: "main" },
          { label: "Desconto", role: "sub" },
          { label: "Mínimo", num: true },
          { label: "Usos", num: true, role: "end" },
          { label: "Por cliente", num: true },
          { label: "Vale até", num: true },
          { label: "Situação", role: "end2" },
          ...(input.editor ? [{ label: "", role: "full" as const }] : []),
        ],
        input.coupons.map((c) => [
          html`<span class="code">${c.code}</span>`,
          describeCoupon(c),
          c.minOrderCents ? formatBRL(c.minOrderCents) : html`<span class="faint">—</span>`,
          html`${c.maxUses === null ? String(c.usesCount) : `${c.usesCount} de ${c.maxUses}`}<span class="m-only"> ${(c.maxUses ?? c.usesCount) === 1 ? "uso" : "usos"}</span>`,
          c.perUserLimit === null ? "sem limite" : `${c.perUserLimit}×`,
          c.expiresAt ? formatDateTime(c.expiresAt).slice(0, 10) : html`<span class="faint">sem prazo</span>`,
          !c.active ? status("Desligado", "off") : c.expiresAt && c.expiresAt <= input.now ? status("Vencido", "warn") : status("Ativo", "ok"),
          ...(input.editor ? [input.editor(c)] : []),
        ]),
      )
    : emptyState("Nenhum cupom ainda.", { mascot: "kex" }),
  { flush: true },
)}
${input.newCouponForm ?? ""}`;
}
