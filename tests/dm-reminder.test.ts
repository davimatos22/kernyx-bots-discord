// O lembrete de pagamento no privado traz o botão para abrir o pedido (QR, "Já paguei" ou
// "Verificar pagamento"), em vez de mandar o comprador procurar a mensagem antiga.
import { describe, expect, it } from "vitest";
import { isAllowedInDm } from "../src/discord/interactions/router.js";
import { orderReminderDm } from "../src/discord/ui/payment.ui.js";

describe("lembrete de pagamento no privado", () => {
  it("tem o botão Ver pedido, que funciona no privado", () => {
    const view = orderReminderDm({ id: "ord1", code: "PED-1", totalCents: 1000, expiresAt: new Date() });
    const json = JSON.stringify(view.components.map((c) => c.toJSON()));
    expect(json).toContain('"custom_id":"order:detail:ord1"');
    expect(isAllowedInDm("order:detail:ord1")).toBe(true);
    expect(json).not.toContain("clica em **Já paguei**.\""); // o texto aponta para o botão daqui
  });
});
