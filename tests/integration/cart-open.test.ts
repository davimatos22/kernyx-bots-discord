// Abrir o carrinho: na primeira vez ele é criado, depois só lido (uma consulta, não uma transação por
// clique). Dois cliques ao mesmo tempo de quem ainda não tem carrinho criam um carrinho só.
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { prisma } from "../../src/database/client.js";
import { addToCart, getCartView } from "../../src/modules/cart/cart.service.js";
import { createCategory, createProduct, customer, hasDatabase, resetDatabase } from "./helpers.js";

describe.skipIf(!hasDatabase)("abrir o carrinho", () => {
  beforeEach(async () => {
    await resetDatabase();
  });
  afterEach(() => {
    vi.restoreAllMocks();
  });
  afterAll(async () => {
    await resetDatabase();
    await prisma.$disconnect();
  });

  it("cria na primeira vez e depois reaproveita o mesmo carrinho", async () => {
    const who = customer();
    const category = await createCategory();
    const product = await createProduct({ categoryId: category.id, stockMode: "UNLIMITED" });
    expect((await getCartView(who)).lines).toEqual([]);
    await addToCart(who, product.id, 2);
    const view = await getCartView(who);
    expect(view.lines.map((l) => [l.productId, l.quantity])).toEqual([[product.id, 2]]);
    expect(await prisma.cart.count()).toBe(1);
  });

  it("dois cliques ao mesmo tempo: o segundo encontra o carrinho que o primeiro acabou de criar", async () => {
    const who = customer();
    await getCartView(who);
    // Simula a corrida: a leitura do segundo clique ainda não via o carrinho, e a criação esbarra no dele.
    const findUnique = prisma.cart.findUnique.bind(prisma.cart);
    vi.spyOn(prisma.cart, "findUnique").mockImplementationOnce((async () => null) as never).mockImplementation(findUnique as never);
    const view = await getCartView(who);
    expect(view.lines).toEqual([]);
    expect(await prisma.cart.count()).toBe(1);
  });

  it("cliques em paralelo de quem ainda não tem carrinho não dão erro e criam um carrinho só", async () => {
    const who = customer();
    const views = await Promise.all([getCartView(who), getCartView(who), getCartView(who)]);
    expect(views.every((v) => v.lines.length === 0)).toBe(true);
    expect(await prisma.cart.count()).toBe(1);
  });
});
