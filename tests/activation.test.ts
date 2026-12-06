// Prazo de ativação dos planos da loja oficial: cálculo das 72 horas e escolha dos alertas.
import { describe, expect, it } from "vitest";
import {
  activationDueAt,
  activationLabel,
  isActivationLate,
  isPlanProduct,
  pendingActivationAlert,
} from "../src/modules/activations/activation.service.js";
import { remainingText } from "../src/discord/ui/activation.ui.js";

const HOUR = 3_600_000;
const settings = { licenseRoleIds: { kex: ["100000000000000001"], nyx: ["100000000000000002"] } };

describe("prazo de 72 horas", () => {
  it("são 72 horas corridas a partir da confirmação, em qualquer fuso", () => {
    const paid = new Date("2026-10-09T22:30:00.000Z"); // 19h30 em Brasília
    expect(activationDueAt(paid).toISOString()).toBe("2026-10-12T22:30:00.000Z");
    // Virada de mês e fim de semana não mudam a conta.
    expect(activationDueAt(new Date("2026-10-30T23:59:59.999Z")).toISOString()).toBe("2026-11-02T23:59:59.999Z");
    expect(activationDueAt(paid).getTime() - paid.getTime()).toBe(72 * HOUR);
  });

  it("atrasado só quando o prazo venceu sem ativar", () => {
    const dueAt = new Date("2026-10-12T22:30:00.000Z");
    const before = new Date(dueAt.getTime() - 1);
    expect(isActivationLate({ status: "WAITING", dueAt }, before)).toBe(false);
    expect(isActivationLate({ status: "IN_PROGRESS", dueAt }, dueAt)).toBe(true);
    expect(isActivationLate({ status: "ACTIVATED", dueAt }, new Date(dueAt.getTime() + HOUR))).toBe(false);
    expect(isActivationLate({ status: "CANCELLED", dueAt }, new Date(dueAt.getTime() + HOUR))).toBe(false);
    expect(activationLabel({ status: "READY", dueAt }, new Date(dueAt.getTime() + HOUR))).toBe("⏰ Atrasado · 📬 Pronto para entrega");
    expect(activationLabel({ status: "WAITING", dueAt }, before)).toBe("🕓 Aguardando preparação");
  });

  it("tempo restante legível", () => {
    const dueAt = new Date("2026-10-12T22:30:00.000Z");
    expect(remainingText({ dueAt }, new Date(dueAt.getTime() - 13 * HOUR))).toBe("faltam 13 h");
    expect(remainingText({ dueAt }, new Date(dueAt.getTime() - 2.5 * HOUR))).toBe("faltam 2 h 30 min");
    expect(remainingText({ dueAt }, new Date(dueAt.getTime() - 20 * 60_000))).toBe("faltam 20 min");
    expect(remainingText({ dueAt }, new Date(dueAt.getTime() + 2 * HOUR))).toBe("atrasado há 2 h");
  });
});

describe("alertas da equipe", () => {
  const dueAt = new Date("2026-10-12T22:30:00.000Z");
  const at = (hoursLeft: number) => new Date(dueAt.getTime() - hoursLeft * HOUR);

  it("24 h, 12 h e 3 h antes, e no atraso: cada um uma vez", () => {
    expect(pendingActivationAlert({ status: "WAITING", dueAt, alertsSent: [] }, at(30))).toBeNull();
    expect(pendingActivationAlert({ status: "WAITING", dueAt, alertsSent: [] }, at(23))).toEqual({ key: "24h", mark: ["24h"] });
    expect(pendingActivationAlert({ status: "WAITING", dueAt, alertsSent: ["24h"] }, at(23))).toBeNull();
    expect(pendingActivationAlert({ status: "IN_PROGRESS", dueAt, alertsSent: ["24h"] }, at(11))).toEqual({ key: "12h", mark: ["12h"] });
    expect(pendingActivationAlert({ status: "READY", dueAt, alertsSent: ["24h", "12h"] }, at(2))).toEqual({ key: "3h", mark: ["3h"] });
    expect(pendingActivationAlert({ status: "READY", dueAt, alertsSent: ["24h", "12h", "3h"] }, at(0))).toEqual({
      key: "atraso",
      mark: ["atraso"],
    });
    expect(pendingActivationAlert({ status: "READY", dueAt, alertsSent: ["24h", "12h", "3h", "atraso"] }, at(-5))).toBeNull();
  });

  it("bot desligado por muito tempo: manda só o mais urgente e marca os que passaram", () => {
    expect(pendingActivationAlert({ status: "WAITING", dueAt, alertsSent: [] }, at(2))).toEqual({ key: "3h", mark: ["24h", "12h", "3h"] });
    expect(pendingActivationAlert({ status: "WAITING", dueAt, alertsSent: ["inicio"] }, at(-1))).toEqual({
      key: "atraso",
      mark: ["24h", "12h", "3h", "atraso"],
    });
  });

  it("ativação concluída ou cancelada não gera alerta", () => {
    expect(pendingActivationAlert({ status: "ACTIVATED", dueAt, alertsSent: [] }, at(-1))).toBeNull();
    expect(pendingActivationAlert({ status: "CANCELLED", dueAt, alertsSent: [] }, at(1))).toBeNull();
  });
});

describe("o que é um plano da loja oficial", () => {
  it("só na central, com entrega Cargo e cargo de licença", () => {
    expect(isPlanProduct({ deliveryType: "ROLE", deliveryRoleId: "100000000000000001" }, settings, true)).toBe(true);
    expect(isPlanProduct({ deliveryType: "ROLE", deliveryRoleId: "100000000000000002" }, settings, true)).toBe(true);
    // Loja de um cliente do Kernyx: nunca.
    expect(isPlanProduct({ deliveryType: "ROLE", deliveryRoleId: "100000000000000001" }, settings, false)).toBe(false);
    // Cargo VIP comum da loja oficial: não é plano.
    expect(isPlanProduct({ deliveryType: "ROLE", deliveryRoleId: "100000000000000099" }, settings, true)).toBe(false);
    expect(isPlanProduct({ deliveryType: "KEY", deliveryRoleId: null }, settings, true)).toBe(false);
  });
});
