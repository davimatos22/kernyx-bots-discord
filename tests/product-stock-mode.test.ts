// Criar produto: na entrega por chave/código só existe um estoque possível (lista de chaves), então o
// bot escolhe sozinho em vez de dar erro e perder o formulário. Nomes do estoque sem jargão.
import { describe, expect, it } from "vitest";
import { STOCK_MODE_LABELS } from "../src/modules/products/product.labels.js";
import { resolveStockMode } from "../src/modules/products/product.validation.js";

describe("estoque escolhido pela entrega", () => {
  it("entrega por chave/código usa a lista de chaves, qualquer que seja a escolha", () => {
    expect(resolveStockMode("KEY", "COUNTER")).toBe("ITEMS");
    expect(resolveStockMode("KEY", "UNLIMITED")).toBe("ITEMS");
    expect(resolveStockMode("KEY", "ITEMS")).toBe("ITEMS");
  });

  it("outras entregas mantêm a escolha; lista de chaves com outra entrega continua recusada com explicação", () => {
    expect(resolveStockMode("TEXT", "COUNTER")).toBe("COUNTER");
    expect(resolveStockMode("ROLE", "UNLIMITED")).toBe("UNLIMITED");
    expect(() => resolveStockMode("TEXT", "ITEMS")).toThrow(/Quantidade fixa ou Ilimitado/);
  });

  it("nomes dos estoques sem jargão", () => {
    expect(STOCK_MODE_LABELS.COUNTER).toMatch(/Quantidade fixa/);
    expect(STOCK_MODE_LABELS.ITEMS).toMatch(/Lista de chaves/);
  });
});
