// Regras de negócio dos produtos.
import { MAX_DELIVERY_FILE_BYTES, PRODUCTS_PER_PAGE, SEARCH_RESULTS_LIMIT } from "../../config/constants.js";
import { formatBRL } from "../../utils/money.js";
import { type Db, prisma } from "../../database/client.js";
import type { DeliveryType, Prisma, Product, StockMode } from "../../generated/prisma/client.js";
import { BusinessRuleError, NotFoundError, ValidationError } from "../../lib/errors.js";
import { audit } from "../audit/audit.service.js";
import { AuditType } from "../audit/audit.types.js";
import { getCategoryOrThrow } from "../categories/category.service.js";
import {
  resolveStockMode,
  validateDeliveryContent,
  validateDescription,
  validateImageUrl,
  validateName,
  validatePrice,
  validateStockCount,
} from "./product.validation.js";

export type ProductWithCategory = Product & { category: { id: string; name: string; active: boolean } | null };

interface CreateProductInput {
  name: string;
  priceCents: number;
  categoryId: string;
  deliveryType: DeliveryType;
  stockMode: StockMode;
  stockCount?: number;
  description?: string | null;
  imageUrl?: string | null;
}

export interface UpdateProductInput {
  name?: string;
  priceCents?: number;
  categoryId?: string;
  imageUrl?: string | null;
}

const withCategory = { category: { select: { id: true, name: true, active: true } } } as const;

export async function createProduct(input: CreateProductInput, actorId: string): Promise<ProductWithCategory> {
  const stockMode = resolveStockMode(input.deliveryType, input.stockMode);
  await getCategoryOrThrow(input.categoryId);

  const data: Prisma.ProductUncheckedCreateInput = {
    name: validateName(input.name),
    priceCents: validatePrice(input.priceCents),
    categoryId: input.categoryId,
    deliveryType: input.deliveryType,
    stockMode,
    stockCount: stockMode === "COUNTER" ? validateStockCount(input.stockCount ?? 0) : 0,
    description: validateDescription(input.description ?? null),
    imageUrl: validateImageUrl(input.imageUrl ?? null),
    active: false,
  };

  const product = await prisma.product.create({ data, include: withCategory });
  await audit({
    type: AuditType.ProductCreated,
    actorId,
    targetType: "product",
    targetId: product.id,
    summary: `Produto "${product.name}" criado.`,
    data: { priceCents: product.priceCents, deliveryType: product.deliveryType, stockMode: product.stockMode },
  });

  if (product.stockMode === "COUNTER" && product.stockCount > 0) {
    await prisma.stockMovement.create({
      data: { productId: product.id, type: "RESTOCK", quantity: product.stockCount, reason: "Estoque inicial", actorId },
    });
  }

  // O produto nasce INATIVO: o administrador ativa depois de conferir tudo.
  return product;
}

export async function updateProduct(id: string, input: UpdateProductInput, actorId: string): Promise<ProductWithCategory> {
  const current = await getProductOrThrow(id);
  const data: Prisma.ProductUncheckedUpdateInput = {};
  if (input.name !== undefined) data.name = validateName(input.name);
  if (input.priceCents !== undefined) data.priceCents = validatePrice(input.priceCents);
  if (input.categoryId !== undefined) {
    await getCategoryOrThrow(input.categoryId);
    data.categoryId = input.categoryId;
  }
  if (input.imageUrl !== undefined) data.imageUrl = validateImageUrl(input.imageUrl);
  if (Object.keys(data).length === 0) throw new ValidationError("Informe pelo menos um campo para alterar.");

  const product = await prisma.product.update({ where: { id }, data, include: withCategory });
  await audit({
    type: AuditType.ProductUpdated,
    actorId,
    targetType: "product",
    targetId: id,
    summary: `Produto "${product.name}" alterado.`,
    data: {
      changes: Object.keys(data),
      ...(input.priceCents !== undefined ? { oldPriceCents: current.priceCents, newPriceCents: product.priceCents } : {}),
    },
  });
  return product;
}

export async function setProductActive(id: string, active: boolean, actorId: string): Promise<ProductWithCategory> {
  const product = await getProductOrThrow(id);
  if (active) {
    if ((product.deliveryType === "TEXT" || product.deliveryType === "LINK") && !product.deliveryContent) {
      throw new BusinessRuleError(
        "Antes de ativar, clique em **📨 Conteúdo** no cartão do produto e escreva o que o cliente recebe.",
      );
    }
    if (product.deliveryType === "FILE" && !(await getCurrentProductFile(id))) {
      throw new BusinessRuleError("Antes de ativar, clique em **📎 Arquivo** no cartão do produto e envie o arquivo que o cliente recebe.");
    }
    if (product.deliveryType === "ROLE" && !product.deliveryRoleId) {
      throw new BusinessRuleError("Antes de ativar, escolha o cargo que o cliente ganha (botão **Cargo**).");
    }
    if (!product.categoryId) throw new BusinessRuleError("Defina uma categoria antes de ativar o produto.");
  }

  const updated = await prisma.product.update({ where: { id }, data: { active }, include: withCategory });
  await audit({
    type: AuditType.ProductStatusChanged,
    actorId,
    targetType: "product",
    targetId: id,
    summary: `Produto "${updated.name}" ${active ? "ativado" : "desativado"}.`,
  });
  return updated;
}

export async function setProductDescription(id: string, description: string | null, actorId: string): Promise<ProductWithCategory> {
  await getProductOrThrow(id);
  const product = await prisma.product.update({
    where: { id },
    data: { description: validateDescription(description) },
    include: withCategory,
  });
  await audit({
    type: AuditType.ProductUpdated,
    actorId,
    targetType: "product",
    targetId: id,
    summary: `Descrição do produto "${product.name}" alterada.`,
  });
  return product;
}

/** Entrega "Cargo": qual cargo o cliente ganha e por quantos dias (null = para sempre). */
export async function setProductRole(
  id: string,
  input: { roleId: string; days: number | null },
  actorId: string,
): Promise<ProductWithCategory> {
  const current = await getProductOrThrow(id);
  if (current.deliveryType !== "ROLE") throw new ValidationError("Este produto não entrega cargo.");
  if (input.days !== null && (!Number.isInteger(input.days) || input.days < 1 || input.days > 3650)) {
    throw new ValidationError("O prazo deve ser de 1 a 3650 dias (ou vazio para \"para sempre\").");
  }
  const product = await prisma.product.update({
    where: { id },
    data: { deliveryRoleId: input.roleId, roleDays: input.days },
    include: withCategory,
  });
  await audit({
    type: AuditType.ProductUpdated,
    actorId,
    targetType: "product",
    targetId: id,
    summary: `Produto "${product.name}" entrega o cargo <@&${input.roleId}> ${input.days ? `por ${input.days} dia(s)` : "para sempre"}.`,
  });
  return product;
}

export async function setDeliveryContent(id: string, content: string, actorId: string): Promise<ProductWithCategory> {
  const current = await getProductOrThrow(id);
  const value = validateDeliveryContent(current.deliveryType, content);
  const product = await prisma.product.update({ where: { id }, data: { deliveryContent: value }, include: withCategory });
  await audit({
    type: AuditType.ProductUpdated,
    actorId,
    targetType: "product",
    targetId: id,
    // O conteúdo em si nunca vai para o log.
    summary: `Conteúdo de entrega do produto "${product.name}" atualizado.`,
  });
  return product;
}

/** "Remove" o produto da loja sem apagar o histórico de pedidos. */
export async function archiveProduct(id: string, actorId: string): Promise<void> {
  const product = await getProductOrThrow(id);
  await prisma.$transaction([
    prisma.product.update({ where: { id }, data: { archivedAt: new Date(), active: false } }),
    prisma.cartItem.deleteMany({ where: { productId: id } }),
  ]);
  await audit({
    type: AuditType.ProductArchived,
    actorId,
    targetType: "product",
    targetId: id,
    summary: `Produto "${product.name}" removido da loja.`,
  });
}

export async function getProductOrThrow(id: string, db: Db = prisma): Promise<ProductWithCategory> {
  const product = await db.product.findFirst({ where: { id, archivedAt: null }, include: withCategory });
  if (!product) throw new NotFoundError("Produto não encontrado.");
  return product;
}

/** Produto mesmo que removido da loja (usado para mostrar "indisponível" nos anúncios). */
export async function getProductIncludingArchived(id: string, db: Db = prisma): Promise<ProductWithCategory> {
  const product = await db.product.findUnique({ where: { id }, include: withCategory });
  if (!product) throw new NotFoundError("Produto não encontrado.");
  return product;
}

/** Produto visível para clientes (ativo, não removido e com categoria ativa). */
export async function getShopProductOrThrow(id: string): Promise<ProductWithCategory> {
  const product = await prisma.product.findFirst({
    where: { id, active: true, archivedAt: null, category: { active: true } },
    include: withCategory,
  });
  if (!product) throw new NotFoundError("Este produto não está disponível no momento.");
  return product;
}

export async function listShopProducts(
  categoryId: string,
  page: number,
): Promise<{ products: Product[]; page: number; totalPages: number; total: number }> {
  const where: Prisma.ProductWhereInput = { categoryId, active: true, archivedAt: null, variantOfId: null, category: { active: true } };
  const total = await prisma.product.count({ where });
  const totalPages = Math.max(1, Math.ceil(total / PRODUCTS_PER_PAGE));
  const safePage = Math.min(Math.max(0, page), totalPages - 1);
  const products = await prisma.product.findMany({
    where,
    orderBy: [{ name: "asc" }],
    skip: safePage * PRODUCTS_PER_PAGE,
    take: PRODUCTS_PER_PAGE,
  });
  return { products, page: safePage, totalPages, total };
}

/** Produtos para o painel web: busca por nome, categoria e situação (à venda, parados, removidos). */
export async function listPanelProducts(
  filters: { search?: string; categoryId?: string; status?: "active" | "inactive" | "archived" },
  db: Db = prisma,
): Promise<ProductWithCategory[]> {
  const search = filters.search?.trim();
  return db.product.findMany({
    where: {
      ...(filters.status === "archived" ? { archivedAt: { not: null } } : { archivedAt: null }),
      ...(filters.status === "active" ? { active: true } : filters.status === "inactive" ? { active: false } : {}),
      ...(filters.categoryId ? { categoryId: filters.categoryId } : {}),
      ...(search ? { name: { contains: search, mode: "insensitive" } } : {}),
    },
    include: withCategory,
    orderBy: [{ active: "desc" }, { name: "asc" }],
    take: 200,
  });
}

export async function listAdminProducts(categoryId?: string): Promise<ProductWithCategory[]> {
  return prisma.product.findMany({
    where: { archivedAt: null, ...(categoryId ? { categoryId } : {}) },
    include: withCategory,
    orderBy: [{ active: "desc" }, { name: "asc" }],
    take: 50,
  });
}

/** Quantos produtos estão à venda (ativos e não removidos). */
export function countActiveProducts(): Promise<number> {
  return prisma.product.count({ where: { active: true, archivedAt: null } });
}

/** Busca na vitrine por nome ou descrição (só produtos visíveis para clientes). */
export async function searchShopProducts(query: string): Promise<Product[]> {
  const text = query.trim().slice(0, 100);
  if (text.length < 2) return [];
  return prisma.product.findMany({
    where: {
      active: true,
      archivedAt: null,
      category: { active: true },
      OR: [
        { name: { contains: text, mode: "insensitive" } },
        { description: { contains: text, mode: "insensitive" } },
      ],
    },
    orderBy: [{ name: "asc" }],
    take: SEARCH_RESULTS_LIMIT,
  });
}

export async function searchProducts(query: string, options: { shopOnly: boolean }): Promise<Product[]> {
  return prisma.product.findMany({
    where: {
      archivedAt: null,
      ...(options.shopOnly ? { active: true, category: { active: true } } : {}),
      ...(query ? { name: { contains: query, mode: "insensitive" } } : {}),
    },
    orderBy: [{ active: "desc" }, { name: "asc" }],
    take: 25,
  });
}

/**
 * Quantidade disponível para venda de cada produto.
 * null = estoque ilimitado.
 */
export async function getAvailability(
  products: Pick<Product, "id" | "stockMode" | "stockCount">[],
  db: Db = prisma,
): Promise<Map<string, number | null>> {
  const result = new Map<string, number | null>();
  const itemProductIds: string[] = [];

  for (const p of products) {
    if (p.stockMode === "UNLIMITED") result.set(p.id, null);
    else if (p.stockMode === "COUNTER") result.set(p.id, p.stockCount);
    else {
      result.set(p.id, 0);
      itemProductIds.push(p.id);
    }
  }

  if (itemProductIds.length > 0) {
    const counts = await db.stockItem.groupBy({
      by: ["productId"],
      where: { productId: { in: itemProductIds }, status: "AVAILABLE" },
      _count: { _all: true },
    });
    for (const row of counts) result.set(row.productId, row._count._all);
  }
  return result;
}

/**
 * Lê a disponibilidade de um produto no mapa.
 * Atenção: null significa ILIMITADO, por isso não usamos "?? 0" aqui.
 */
export function availabilityOf(map: Map<string, number | null>, productId: string): number | null {
  return map.has(productId) ? (map.get(productId) as number | null) : 0;
}

export async function getProductAvailability(
  product: Pick<Product, "id" | "stockMode" | "stockCount">,
): Promise<number | null> {
  const map = await getAvailability([product]);
  return availabilityOf(map, product.id);
}

// ---------------------------------------------------------------------
// Arquivo de entrega (produtos com entrega "Arquivo")
// ---------------------------------------------------------------------

export interface ProductFileInfo {
  id: string;
  name: string;
  size: number;
  createdAt: Date;
}

/** Arquivo atual do produto (o mais recente), sem o conteúdo. */
export async function getCurrentProductFile(productId: string, db: Db = prisma): Promise<ProductFileInfo | null> {
  return db.productFile.findFirst({
    where: { productId },
    orderBy: { createdAt: "desc" },
    select: { id: true, name: true, size: true, createdAt: true },
  });
}

/** Salva um novo arquivo de entrega. Os antigos ficam guardados para quem já comprou. */
export async function saveProductFile(
  productId: string,
  file: { name: string; contentType: string | null; data: Buffer },
  actorId: string,
): Promise<ProductFileInfo> {
  const product = await getProductOrThrow(productId);
  if (product.deliveryType !== "FILE") throw new ValidationError("Este produto não usa entrega por arquivo.");
  if (file.data.length === 0) throw new ValidationError("O arquivo está vazio.");
  if (file.data.length > MAX_DELIVERY_FILE_BYTES) {
    throw new ValidationError(`O arquivo pode ter no máximo ${Math.floor(MAX_DELIVERY_FILE_BYTES / 1024 / 1024)} MB.`);
  }
  const name = file.name.replace(/[\\/:*?"<>|]+/g, "_").slice(0, 100) || "arquivo";

  const saved = await prisma.productFile.create({
    data: { productId, name, contentType: file.contentType, size: file.data.length, data: new Uint8Array(file.data), uploadedBy: actorId },
    select: { id: true, name: true, size: true, createdAt: true },
  });
  await audit({
    type: AuditType.ProductFileUploaded,
    actorId,
    targetType: "product",
    targetId: productId,
    summary: `Arquivo de entrega do produto "${product.name}" atualizado (${saved.name}).`,
  });
  return saved;
}

/** Conteúdo dos arquivos (para anexar na entrega). */
export async function loadProductFiles(ids: string[]): Promise<{ id: string; name: string; data: Buffer }[]> {
  if (ids.length === 0) return [];
  const files = await prisma.productFile.findMany({ where: { id: { in: ids } }, select: { id: true, name: true, data: true } });
  return files.map((f) => ({ id: f.id, name: f.name, data: Buffer.from(f.data) }));
}

/** Promoção relâmpago: preço especial por algumas horas (null encerra agora). */
export async function setProductPromo(
  id: string,
  promo: { priceCents: number; hours: number } | null,
  actorId: string,
): Promise<ProductWithCategory> {
  const current = await getProductOrThrow(id);
  if (promo) {
    if (promo.priceCents <= 0 || promo.priceCents >= current.priceCents) {
      throw new ValidationError("O preço da promoção precisa ser maior que zero e menor que o preço normal.");
    }
    if (!Number.isInteger(promo.hours) || promo.hours < 1 || promo.hours > 720) {
      throw new ValidationError("A promoção pode durar de 1 a 720 horas (30 dias).");
    }
  }
  const endsAt = promo ? new Date(Date.now() + promo.hours * 3_600_000) : null;
  const product = await prisma.product.update({
    where: { id },
    data: { promoPriceCents: promo?.priceCents ?? null, promoEndsAt: endsAt },
    include: withCategory,
  });
  await audit({
    type: AuditType.ProductUpdated,
    actorId,
    targetType: "product",
    targetId: id,
    summary: promo
      ? `Promoção relâmpago em "${product.name}": ${formatBRL(promo.priceCents)} (de ${formatBRL(current.priceCents)}) por ${promo.hours}h.`
      : `Promoção de "${product.name}" encerrada.`,
  });
  return product;
}

/** Tira as promoções que já acabaram (os anúncios voltam ao preço normal). */
export async function endExpiredPromos(now = new Date()): Promise<number> {
  const expired = await prisma.product.findMany({
    where: { promoEndsAt: { lte: now } },
    select: { id: true, name: true },
  });
  for (const product of expired) {
    await prisma.product.update({ where: { id: product.id }, data: { promoPriceCents: null, promoEndsAt: null } });
    await audit({
      type: AuditType.ProductUpdated,
      actorId: "system",
      targetType: "product",
      targetId: product.id,
      summary: `Promoção de "${product.name}" acabou: voltou ao preço normal.`,
    });
  }
  return expired.length;
}

// ---------------------------------------------------------------------
// Variações (ex.: "VIP 30 dias" com as opções 90 e 365 dias)
// ---------------------------------------------------------------------

/** Variações à venda de um produto principal, da mais barata para a mais cara. */
export function listVariants(mainId: string, onlyActive = true, db: Db = prisma): Promise<Product[]> {
  return db.product.findMany({
    where: { variantOfId: mainId, archivedAt: null, ...(onlyActive ? { active: true } : {}) },
    orderBy: [{ priceCents: "asc" }, { name: "asc" }],
  });
}

/** Produtos que podem virar variação deste (mesma categoria, sem variações próprias). */
export async function listVariantCandidates(mainId: string, db: Db = prisma): Promise<Product[]> {
  const main = await getProductOrThrow(mainId, db);
  return db.product.findMany({
    where: {
      id: { not: mainId },
      categoryId: main.categoryId,
      archivedAt: null,
      OR: [{ variantOfId: null }, { variantOfId: mainId }],
      variants: { none: {} },
    },
    orderBy: [{ priceCents: "asc" }, { name: "asc" }],
    take: 25,
  });
}

/** Define quais produtos são variações deste (os que saírem da lista voltam a ser produtos soltos). */
export async function setProductVariants(mainId: string, variantIds: string[], actorId: string): Promise<void> {
  const main = await getProductOrThrow(mainId);
  if (main.variantOfId) throw new BusinessRuleError("Este produto já é uma variação de outro. Escolha as variações no produto principal.");
  const ids = [...new Set(variantIds)].filter((id) => id !== mainId);
  const allowed = new Set((await listVariantCandidates(mainId)).map((p) => p.id));
  if (ids.some((id) => !allowed.has(id))) throw new ValidationError("Alguma das opções não pode ser variação deste produto.");
  await prisma.$transaction([
    prisma.product.updateMany({ where: { variantOfId: mainId, id: { notIn: ids } }, data: { variantOfId: null } }),
    prisma.product.updateMany({ where: { id: { in: ids } }, data: { variantOfId: mainId } }),
  ]);
  await audit({
    type: AuditType.ProductUpdated,
    actorId,
    targetType: "product",
    targetId: mainId,
    summary: ids.length > 0 ? `Produto "${main.name}" agora tem ${ids.length} variação(ões).` : `Produto "${main.name}" ficou sem variações.`,
  });
}
