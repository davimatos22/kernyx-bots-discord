// Resumo da instalação em um clique (/config instalar e /seguranca instalar).
import type { SetupLine } from "../setup.js";
import type { View } from "../types.js";
import { type Character, withCharacter } from "./characters.js";
import { Colors } from "./theme.js";
import { card, divider, text } from "./v2.js";

export function setupResultView(input: { title: string; lines: SetupLine[]; next: string[]; who: Character }): View {
  const created = input.lines.filter((l) => l.created).length;
  return {
    components: [
      card(Colors.success, [
        withCharacter(
          `## ${input.title}\n${created > 0 ? `Criei ou atualizei ${created} ${created === 1 ? "coisa" : "coisas"}. O que já existia ficou como estava.` : "Estava tudo pronto, não precisei criar nada."}`,
          input.who,
          input.who === "kex" ? "comemorando" : "neutra",
        ),
        divider(),
        text(input.lines.map((l) => `${l.created ? "✅" : "▫️"} ${l.text}`).join("\n")),
        divider(),
        text(`### Agora é com você\n${input.next.map((step, index) => `**${index + 1}.** ${step}`).join("\n")}`),
      ]),
    ],
  };
}
