import { describe, expect, it } from "vitest";
import { allowedSources, canTransition } from "../src/modules/orders/order-status.js";

describe("transições de status do pedido", () => {
  it("permite o fluxo normal de compra", () => {
    expect(canTransition("PENDING", "WAITING_PAYMENT")).toBe(true);
    expect(canTransition("WAITING_PAYMENT", "PAID")).toBe(true);
    expect(canTransition("PAID", "DELIVERED")).toBe(true);
  });

  it("nunca deixa cancelar ou expirar um pedido já pago", () => {
    expect(canTransition("PAID", "CANCELLED")).toBe(false);
    expect(canTransition("PAID", "EXPIRED")).toBe(false);
    expect(canTransition("DELIVERED", "CANCELLED")).toBe(false);
  });

  it("não permite pular direto de pendente para pago", () => {
    expect(canTransition("PENDING", "PAID")).toBe(false);
  });

  it("status finais não mudam mais", () => {
    for (const status of ["CANCELLED", "EXPIRED", "FAILED", "REFUNDED"] as const) {
      expect(canTransition(status, "PAID")).toBe(false);
    }
  });

  it("lista as origens válidas para cancelamento", () => {
    expect(allowedSources("CANCELLED").sort()).toEqual(["PENDING", "WAITING_PAYMENT"]);
  });
});
