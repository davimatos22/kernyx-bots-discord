// Telas dos sorteios.
import { ButtonStyle } from "discord.js";
import type { Giveaway } from "../../modules/giveaways/giveaway.service.js";
import { discordTime, truncate } from "../../utils/text.js";
import { CID } from "../custom-ids.js";
import type { View } from "../types.js";
import { withCharacter } from "./characters.js";
import { Colors } from "./theme.js";
import { button, card, divider, facts, row, text } from "./v2.js";

export function giveawayView(giveaway: Giveaway, entries: number, color: number): View {
  const ended = Boolean(giveaway.endedAt);
  const winners = giveaway.winnerIds.length > 0 ? giveaway.winnerIds.map((id) => `<@${id}>`).join(", ") : "ninguém participou";
  return {
    components: [
      card(ended ? Colors.neutral : color, [
        withCharacter(
          `## 🎁 Sorteio: ${truncate(giveaway.prize, 180)}\n` +
            (ended
              ? `Acabou ${discordTime(giveaway.endsAt, "R")}. ${giveaway.winnerIds.length === 1 ? "Ganhador" : "Ganhadores"}: ${winners}`
              : `Clique em **Participar** pra entrar. O resultado sai ${discordTime(giveaway.endsAt, "R")}.`),
          "kex",
          ended ? "comemorando" : "piscando",
        ),
        divider(),
        text(
          facts([
            ["Ganhadores", String(giveaway.winnersCount)],
            ["Participantes", String(entries)],
            [ended ? "Acabou" : "Acaba", discordTime(giveaway.endsAt, "f")],
            giveaway.customersOnly ? ["Quem pode", "só quem já comprou na loja"] : null,
          ]),
        ),
        !ended && row(button(CID.giveawayJoin(giveaway.id), "Participar", ButtonStyle.Success, "🎁")),
        text(`-# Organizado por <@${giveaway.createdBy}> · clicar de novo tira você do sorteio`),
      ]),
    ],
  };
}

/** Anúncio do resultado (marca os ganhadores). */
export function giveawayResultView(giveaway: Giveaway, winners: string[], reroll = false): View {
  return {
    components: [
      card(Colors.success, [
        text(
          winners.length > 0
            ? `## 🎉 ${reroll ? "Novo sorteio" : "Resultado"}: ${truncate(giveaway.prize, 180)}\n` +
                `Parabéns ${winners.map((id) => `<@${id}>`).join(", ")}! Fala com a equipe pra receber o prêmio.`
            : `## 😕 Sorteio sem ganhador: ${truncate(giveaway.prize, 180)}\nNinguém (mais) participou.`,
        ),
      ]),
    ],
  };
}
