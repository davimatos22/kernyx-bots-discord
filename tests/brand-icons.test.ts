// Ícones da marca: os emojis comuns conhecidos viram os emojis do bot nos textos, botões e menus.
import { ButtonStyle, StringSelectMenuBuilder } from "discord.js";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { isAllowedInDm } from "../src/discord/interactions/router.js";
import { brandText, setLoadedIcons } from "../src/discord/ui/icons.js";
import { button, row } from "../src/discord/ui/v2.js";
import { renderIconPng } from "../src/modules/branding/render.js";
import { ICON_NAMES } from "../src/modules/branding/icon-paths.js";

const markup = (name: string) => `<:kx_${name}:${"1".repeat(19)}>`;

describe("ícones da marca nas mensagens", () => {
  beforeAll(() => setLoadedIcons(ICON_NAMES.map((name) => [name, markup(name)])));
  afterAll(() => setLoadedIcons([]));

  it("textos: os emojis das telas novas também viram ícones (fora de trechos de código)", () => {
    expect(brandText("🚀 Ativação · 🖼️ Foto · 🚨 Denúncia · 🏪 Loja")).toBe(
      `${markup("rocket")} Ativação · ${markup("image")} Foto · ${markup("warn")} Denúncia · ${markup("shop")} Loja`,
    );
    // As bolinhas de situação ficam comuns (listas longas); trechos de código ficam como estão.
    expect(brandText("🟢 ativo · 🔴 vencido · ✅ pronto · `🚀 no código`")).toBe(`🟢 ativo · 🔴 vencido · ${markup("check")} pronto · \`🚀 no código\``);
    expect(brandText("🏆 ranking")).toBe("🏆 ranking"); // sem ícone equivalente: fica o emoji comum
  });

  it("botões e menus usam o emoji do bot", () => {
    expect(button("x", "Ativação", undefined, "🚀").toJSON().emoji).toMatchObject({ id: "1".repeat(19), name: "kx_rocket" });
    const menu = new StringSelectMenuBuilder()
      .setCustomId("m")
      .addOptions([
        { label: "Denunciar", value: "a", emoji: "🚨" },
        { label: "Ranking", value: "b", emoji: "🏆" },
      ]);
    const json = row(menu).toJSON().components[0] as { options: { emoji?: { id?: string; name?: string } }[] };
    expect(json.options[0]!.emoji).toMatchObject({ id: "1".repeat(19), name: "kx_warn" });
    expect(json.options[1]!.emoji).toMatchObject({ name: "🏆" });
  });

  it("todos os ícones viram imagem (inclusive os novos)", () => {
    for (const name of ICON_NAMES) {
      const png = renderIconPng(name, "#22D3EE");
      expect(png.subarray(1, 4).toString("latin1"), name).toBe("PNG");
      expect(png.length, name).toBeGreaterThan(500);
    }
  });
});

describe("botões e mensagens privadas", () => {
  beforeAll(() => setLoadedIcons(ICON_NAMES.map((name) => [name, markup(name)])));
  afterAll(() => setLoadedIcons([]));

  it("botão azul (Primary) usa o emoji comum: o ícone na cor da loja sumiria no fundo", () => {
    expect(button("x", "Informar meu servidor", ButtonStyle.Primary, "🏠").toJSON().emoji).toMatchObject({ name: "🏠" });
    expect(button("x", "Ver pedido", ButtonStyle.Secondary, "🧾").toJSON().emoji).toMatchObject({ name: "kx_orders" });
  });

  it("na mensagem privada, o cliente consegue informar o servidor; as ações da equipe continuam bloqueadas", () => {
    expect(isAllowedInDm("act:guild:o1")).toBe(true);
    expect(isAllowedInDm("act:guildsend:o1")).toBe(true);
    expect(isAllowedInDm("act:stage:o1:ACTIVATED")).toBe(false);
    expect(isAllowedInDm("store:suspend:loja")).toBe(false);
  });
});
