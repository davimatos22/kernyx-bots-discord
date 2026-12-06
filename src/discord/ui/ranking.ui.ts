// Ranking de compradores (/ranking).
import type { TopBuyer } from "../../modules/stats/stats.service.js";
import type { View } from "../types.js";
import { withCharacter } from "./characters.js";
import { card, divider, text } from "./v2.js";

const MEDALS = ["🥇", "🥈", "🥉"];

export function rankingView(input: { buyers: TopBuyer[]; period: "mes" | "sempre"; color: number; viewerId: string }): View {
  const title = input.period === "mes" ? "🏆 Quem mais comprou nos últimos 30 dias" : "🏆 Quem mais comprou desde sempre";
  const lines = input.buyers.map(
    (b, i) =>
      `${MEDALS[i] ?? `\`${String(i + 1).padStart(2, "0")}\``}  <@${b.discordId}> · **${b.orders}** ${b.orders === 1 ? "compra" : "compras"}` +
      (b.discordId === input.viewerId ? "  ← você" : ""),
  );
  return {
    components: [
      card(input.color, [
        withCharacter(`## ${title}`, "kex", "comemorando"),
        divider(),
        text(lines.length > 0 ? lines.join("\n") : "Ninguém comprou nesse período ainda. Que tal ser o primeiro?"),
        text("-# Conta os pedidos pagos. Valores não aparecem aqui."),
      ]),
    ],
  };
}
