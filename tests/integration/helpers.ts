// Ajudantes dos testes com banco: limpar as tabelas e criar dados de exemplo.
import { type Db, prisma } from "../../src/database/client.js";
import type { DeliveryType, StockMode } from "../../src/generated/prisma/client.js";
import { clearSettingsCache } from "../../src/modules/settings/settings.service.js";

export const hasDatabase = process.env.HAS_TEST_DATABASE === "true";

const TABLES = [
  "plan_activations",
  "payment_events",
  "webhook_events",
  "oauth_states",
  "cart_channels",
  "order_channels",
  "dashboard_sessions",
  "dashboard_commands",
  "dashboard_login_states",
  "ticket_transcripts",
  "role_grants",
  "stock_alerts",
  "giveaway_entries",
  "giveaways",
  "mod_actions",
  "role_panels",
  "server_backups",
  "reviews",
  "tickets",
  "stock_movements",
  "stock_items",
  "stock_reservations",
  "order_items",
  "orders",
  "payment_integrations",
  "cart_items",
  "carts",
  "product_files",
  "products",
  "categories",
  "coupons",
  "settings",
  "audit_logs",
  "users",
];

/** Schemas que os testes podem limpar: loja_test e variações (TEST_SCHEMA=loja_test_2). */
export function isTestSchema(schema: string): boolean {
  return /^loja_test(_[a-z0-9_]+)?$/.test(schema);
}

/** Apaga tudo do schema de teste (confere antes que NÃO é o schema da loja). */
export async function resetDatabase(db: Db = prisma): Promise<void> {
  const [{ schema }] = await db.$queryRaw<{ schema: string }[]>`SELECT current_schema() AS schema`;
  if (!isTestSchema(schema)) throw new Error(`Recusado: os testes só limpam schemas de teste (loja_test...) (atual: ${schema}).`);
  await db.$executeRawUnsafe(`TRUNCATE TABLE ${TABLES.map((t) => `"${t}"`).join(", ")} RESTART IDENTITY CASCADE`);
  clearSettingsCache();
}

let userSeq = 0;
export function customer(name = "cliente") {
  userSeq += 1;
  return { discordId: String(200000000000000000n + BigInt(userSeq)), username: `${name}-${userSeq}` };
}

export async function createCategory(name = "Categoria") {
  return prisma.category.create({ data: { name: `${name} ${Date.now()}-${Math.random()}` } });
}

export async function createProduct(options: {
  categoryId: string;
  priceCents?: number;
  deliveryType?: DeliveryType;
  stockMode?: StockMode;
  stockCount?: number;
  deliveryContent?: string | null;
  keys?: string[];
}) {
  const product = await prisma.product.create({
    data: {
      name: `Produto ${Math.random().toString(36).slice(2, 8)}`,
      priceCents: options.priceCents ?? 1000,
      categoryId: options.categoryId,
      deliveryType: options.deliveryType ?? "MANUAL",
      stockMode: options.stockMode ?? "COUNTER",
      stockCount: options.stockCount ?? 10,
      deliveryContent: options.deliveryContent ?? null,
      active: true,
    },
  });
  if (options.keys?.length) {
    await prisma.stockItem.createMany({ data: options.keys.map((content) => ({ productId: product.id, content })) });
  }
  return product;
}

export async function stockOf(productId: string): Promise<number> {
  return (await prisma.product.findUniqueOrThrow({ where: { id: productId }, select: { stockCount: true } })).stockCount;
}
