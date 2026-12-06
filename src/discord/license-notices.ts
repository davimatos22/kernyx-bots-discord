// Avisos de licença no Discord do cliente: quando o plano vence, a equipe fica sabendo (uma vez por dia)
// e entende o que deixou de funcionar.
import type { Client } from "discord.js";
import { KERNYX_SUPPORT_URL } from "../config/constants.js";
import { hasModule } from "../config/env.js";
import { currentLicense } from "../modules/licenses/license-guard.js";
import type { LicensedProduct, LicenseStatus } from "../modules/licenses/license.js";
import { discordTime } from "../utils/text.js";
import { sendToStaffChannel } from "./notify.js";
import type { View } from "./types.js";
import { Colors } from "./ui/theme.js";
import { card, linkButton, row, text } from "./ui/v2.js";

const NAMES: Record<LicensedProduct, string> = { kex: "Kex (loja)", nyx: "Nyx (segurança)" };
const lastWarned = new Map<LicensedProduct, number>();

/** Uma linha sobre a licença, para os painéis /config ver e /seguranca ver. */
export function licenseLine(product: LicensedProduct, status: LicenseStatus): string | null {
  switch (status.state) {
    case "free":
    case "unchecked":
      return null;
    case "active":
      return status.until ? `🔑 Plano do ${NAMES[product]} em dia até ${discordTime(status.until, "d")}.` : `🔑 Plano do ${NAMES[product]} em dia.`;
    case "grace":
      return `⚠️ O plano do ${NAMES[product]} venceu ${discordTime(status.until, "R")}. Tudo funciona até ${discordTime(status.graceUntil, "f")}: renove para não parar.`;
    case "expired":
      return product === "kex"
        ? `⛔ O plano do ${NAMES[product]} venceu: a loja não aceita pedidos novos. Renove na loja do Kernyx.`
        : `⛔ O plano do ${NAMES[product]} venceu: só a verificação continua ligada. Renove na loja do Kernyx.`;
    case "suspended":
      return (
        `🚫 O Kernyx suspendeu ${product === "kex" ? "a loja" : "a Nyx"}${status.since ? ` ${discordTime(status.since, "R")}` : ""}: ` +
        (product === "kex" ? "ela não aceita pedidos novos." : "só a verificação continua ligada.") +
        ` Motivo: ${status.reason}`
      );
  }
}

function warningView(product: LicensedProduct, status: LicenseStatus): View | null {
  const line = licenseLine(product, status);
  if (!line || (status.state !== "grace" && status.state !== "expired" && status.state !== "suspended")) return null;
  if (status.state === "suspended") {
    return {
      components: [
        card(Colors.danger, [
          text(
            `## 🚫 Suspensão pelo Kernyx\n${line}\n` +
              "Pedidos já feitos continuam normalmente: quem já pagou recebe. Para entender ou resolver, fale com o Kernyx por ticket.",
          ),
          row(linkButton(KERNYX_SUPPORT_URL, "Falar com o Kernyx", "💬")),
        ]),
      ],
    };
  }
  return {
    components: [
      card(status.state === "expired" ? Colors.danger : Colors.warning, [
        text(`## 🔑 Plano do ${NAMES[product]}\n${line}\n-# Pedidos já feitos continuam normalmente. Dúvidas: fale com o Kernyx.`),
      ]),
    ],
  };
}

/** Tarefa (a cada hora): avisa a equipe, no máximo uma vez por dia, se o plano venceu ou está vencendo. */
export async function warnAboutLicense(client: Client): Promise<void> {
  const products: LicensedProduct[] = [hasModule("loja") ? "kex" : null, hasModule("seguranca") ? "nyx" : null].filter(
    (p): p is LicensedProduct => p !== null,
  );
  let suspensionSent = false;
  for (const product of products) {
    const status = await currentLicense(product);
    const view = warningView(product, status);
    if (!view) {
      lastWarned.delete(product);
      continue;
    }
    if (Date.now() - (lastWarned.get(product) ?? 0) < 24 * 60 * 60_000) continue;
    lastWarned.set(product, Date.now());
    // A suspensão vale para o bot inteiro: um aviso só, mesmo com a loja e a segurança juntas.
    if (status.state === "suspended" && suspensionSent) continue;
    suspensionSent ||= status.state === "suspended";
    await sendToStaffChannel(client, view, { ping: true });
  }
}
