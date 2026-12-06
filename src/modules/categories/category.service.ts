// Regras de negócio das categorias.
import { CATEGORIES_PER_PAGE } from "../../config/constants.js";
import { type Db, isUniqueConstraintError, prisma } from "../../database/client.js";
import type { Category } from "../../generated/prisma/client.js";
import { BusinessRuleError, NotFoundError, ValidationError } from "../../lib/errors.js";
import { audit } from "../audit/audit.service.js";
import { AuditType } from "../audit/audit.types.js";

export interface CategoryInput {
  name?: string;
  description?: string | null;
  emoji?: string | null;
  position?: number;
  active?: boolean;
}

function validate(input: CategoryInput): CategoryInput {
  const out: CategoryInput = { ...input };
  if (input.name !== undefined) {
    const name = input.name.trim();
    if (name.length < 1 || name.length > 50) throw new ValidationError("O nome da categoria deve ter de 1 a 50 caracteres.");
    out.name = name;
  }
  if (input.description !== undefined && input.description !== null) {
    const description = input.description.trim();
    if (description.length > 200) throw new ValidationError("A descrição da categoria pode ter no máximo 200 caracteres.");
    out.description = description || null;
  }
  if (input.emoji !== undefined && input.emoji !== null) {
    const emoji = input.emoji.trim();
    if (emoji.length > 64) throw new ValidationError("Emoji inválido.");
    out.emoji = emoji || null;
  }
  if (input.position !== undefined && (!Number.isInteger(input.position) || input.position < 0 || input.position > 999)) {
    throw new ValidationError("A posição deve ser um número de 0 a 999.");
  }
  return out;
}

export async function createCategory(input: CategoryInput & { name: string }, actorId: string): Promise<Category> {
  const data = validate(input);
  try {
    const category = await prisma.category.create({
      data: {
        name: data.name!,
        description: data.description ?? null,
        emoji: data.emoji ?? null,
        position: data.position ?? 0,
        active: data.active ?? true,
      },
    });
    await audit({
      type: AuditType.CategoryCreated,
      actorId,
      targetType: "category",
      targetId: category.id,
      summary: `Categoria "${category.name}" criada.`,
    });
    return category;
  } catch (err) {
    if (isUniqueConstraintError(err)) throw new ValidationError("Já existe uma categoria com esse nome.");
    throw err;
  }
}

export async function updateCategory(id: string, input: CategoryInput, actorId: string): Promise<Category> {
  await getCategoryOrThrow(id);
  const data = validate(input);
  try {
    const category = await prisma.category.update({ where: { id }, data });
    await audit({
      type: AuditType.CategoryUpdated,
      actorId,
      targetType: "category",
      targetId: id,
      summary: `Categoria "${category.name}" alterada.`,
      data: { changes: Object.keys(data) },
    });
    return category;
  } catch (err) {
    if (isUniqueConstraintError(err)) throw new ValidationError("Já existe uma categoria com esse nome.");
    throw err;
  }
}

export async function deleteCategory(id: string, actorId: string): Promise<void> {
  const category = await getCategoryOrThrow(id);
  const productCount = await prisma.product.count({ where: { categoryId: id } });
  if (productCount > 0) {
    throw new BusinessRuleError(
      `A categoria "${category.name}" tem ${productCount} produto(s) vinculado(s), incluindo removidos. ` +
        "Para escondê-la da loja, desative-a com /admin categoria editar ativo:False.",
    );
  }
  await prisma.category.delete({ where: { id } });
  await audit({
    type: AuditType.CategoryDeleted,
    actorId,
    targetType: "category",
    targetId: id,
    summary: `Categoria "${category.name}" removida.`,
  });
}

export async function getCategoryOrThrow(id: string): Promise<Category> {
  const category = await prisma.category.findUnique({ where: { id } });
  if (!category) throw new NotFoundError("Categoria não encontrada.");
  return category;
}

export async function listCategories(db: Db = prisma): Promise<(Category & { productCount: number })[]> {
  const categories = await db.category.findMany({
    orderBy: [{ position: "asc" }, { name: "asc" }],
    include: { _count: { select: { products: { where: { archivedAt: null } } } } },
  });
  return categories.map(({ _count, ...c }) => ({ ...c, productCount: _count.products }));
}

/** Categorias que aparecem na loja: ativas e com pelo menos um produto ativo. */
export type ShopCategory = Category & { productCount: number };

export async function listShopCategories(
  page = 0,
): Promise<{ categories: ShopCategory[]; page: number; totalPages: number; total: number }> {
  const visibleProducts = { active: true, archivedAt: null, variantOfId: null };
  const where = { active: true, products: { some: visibleProducts } };
  const total = await prisma.category.count({ where });
  const totalPages = Math.max(1, Math.ceil(total / CATEGORIES_PER_PAGE));
  const safePage = Math.min(Math.max(0, page), totalPages - 1);
  const rows = await prisma.category.findMany({
    where,
    orderBy: [{ position: "asc" }, { name: "asc" }],
    include: { _count: { select: { products: { where: visibleProducts } } } },
    skip: safePage * CATEGORIES_PER_PAGE,
    take: CATEGORIES_PER_PAGE,
  });
  return {
    categories: rows.map(({ _count, ...c }) => ({ ...c, productCount: _count.products })),
    page: safePage,
    totalPages,
    total,
  };
}

export async function searchCategories(query: string, limit = 25): Promise<Category[]> {
  return prisma.category.findMany({
    where: query ? { name: { contains: query, mode: "insensitive" } } : {},
    orderBy: [{ position: "asc" }, { name: "asc" }],
    take: limit,
  });
}
