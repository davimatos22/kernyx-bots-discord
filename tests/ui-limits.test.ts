// Monta todas as telas com o máximo de dados e confere os limites do Discord
// para mensagens no visual novo: até 40 componentes e 4000 caracteres de texto.
import { describe, expect, it } from "vitest";
import type { View } from "../src/discord/types.js";
import { withNotice } from "../src/discord/ui/common.js";
import { MAX_MESSAGE_COMPONENTS, MAX_MESSAGE_TEXT } from "../src/discord/ui/v2.js";
import { setCharacterImages } from "../src/discord/ui/characters.js";
import { setLoadedIcons } from "../src/discord/ui/icons.js";
import { ICON_NAMES } from "../src/modules/branding/icon-paths.js";
import { isAllowedInDm } from "../src/discord/interactions/router.js";
import { buildSampleViews } from "./fixtures/ui-samples.js";

// Mede com os ícones próprios e os personagens carregados: cada ícone ocupa bem mais
// texto que um emoji comum, e o personagem ao lado soma componentes.
setLoadedIcons(ICON_NAMES.map((name) => [name, `<:kx_${name}:${"9".repeat(19)}>`]));
setCharacterImages(
  ["kex-joinha", "kex-piscando", "kex-pensando", "kex-surpreso", "kex-comemorando", "kex-dormindo", "nyx-neutra"].map((key) => [
    key,
    `https://cdn.discordapp.com/emojis/${"9".repeat(19)}.png?size=160`,
  ]),
);

interface Node {
  type?: number;
  content?: string;
  custom_id?: string;
  options?: { value: string }[];
  components?: Node[];
  accessory?: Node;
}

function measure(view: View, extraComponents: number) {
  let components = extraComponents;
  let text = 0;
  const customIds: string[] = [];
  const duplicatedOptions: string[] = [];
  const walk = (node: Node) => {
    components += 1;
    if (node.type === 10 && typeof node.content === "string") text += node.content.length;
    if (node.custom_id) customIds.push(node.custom_id);
    if (node.options) {
      const values = node.options.map((o) => o.value);
      if (new Set(values).size !== values.length) duplicatedOptions.push(node.custom_id ?? "?");
    }
    node.components?.forEach(walk);
    if (node.accessory) walk(node.accessory);
  };
  for (const component of view.components) walk(component.toJSON() as Node);
  const duplicatedIds = customIds.filter((id, index) => customIds.indexOf(id) !== index);
  return { components, text, duplicatedIds, duplicatedOptions };
}

describe("limites do Discord em todas as telas", () => {
  for (const sample of buildSampleViews()) {
    it(sample.name, () => {
      const view = sample.notice ? withNotice(sample.view, { kind: "success", text: "✅ ".padEnd(300, "x") }) : sample.view;
      const { components, text, duplicatedIds, duplicatedOptions } = measure(view, sample.dm ? 2 : 0);
      expect(components, `${components} componentes`).toBeLessThanOrEqual(MAX_MESSAGE_COMPONENTS);
      expect(text, `${text} caracteres`).toBeLessThanOrEqual(MAX_MESSAGE_TEXT);
      expect((view.files ?? []).length, "anexos").toBeLessThanOrEqual(10);
      expect(duplicatedIds, "botões/menus com o mesmo identificador").toEqual([]);
      expect(duplicatedOptions, "menus com opções repetidas").toEqual([]);
    });
  }

  it("mensagens no privado: todo botão funciona lá (os da equipe não funcionam na DM)", () => {
    const blocked: string[] = [];
    for (const sample of buildSampleViews().filter((s) => s.dm)) {
      for (const component of sample.view.components) {
        const ids = JSON.stringify(component.toJSON()).match(/"custom_id":"[^"]+"/g) ?? [];
        for (const id of ids.map((m) => m.slice(13, -1))) if (!isAllowedInDm(id)) blocked.push(`${sample.name}: ${id}`);
      }
    }
    expect(blocked).toEqual([]);
  });

  it("entrega muito longa vira arquivo .txt (nada é cortado)", () => {
    const sample = buildSampleViews().find((s) => s.name === "entrega enorme")!;
    expect(sample.view.files?.some((f) => f.name?.endsWith(".txt"))).toBe(true);
  });
});
