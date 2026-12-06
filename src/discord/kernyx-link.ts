// Link para o comprador denunciar uma loja ao Kernyx (golpe, pagamento sem entrega, produto proibido).
import { KERNYX_SUPPORT_URL } from "../config/constants.js";
import { env, isCentral } from "../config/env.js";

/**
 * Só nos bots dos clientes do Kernyx (com licença). Na loja do próprio Kernyx quem atende já é o
 * Kernyx, e uma instalação própria (sem licença) não tem relação com o Kernyx.
 */
export function kernyxReportUrl(): string | null {
  return env.LICENSE_ENFORCED && !isCentral() ? KERNYX_SUPPORT_URL : null;
}

/**
 * Como ligar uma permissão especial do bot (Developer Portal). Nos bots dos clientes quem tem acesso ao
 * Developer Portal é o Kernyx, então o lojista é mandado ao suporte; na central e em instalação própria,
 * o próprio dono liga.
 */
export function specialPermissionHint(
  intent: "Server Members Intent" | "Message Content Intent",
  options: { client?: boolean } = {},
): string {
  const client = options.client ?? (env.LICENSE_ENFORCED && !isCentral());
  return client
    ? `falta uma permissão especial que só o Kernyx liga: fale com o suporte do Kernyx (${KERNYX_SUPPORT_URL})`
    : `ligue a **${intent}** (Developer Portal → Bot) e reinicie o bot`;
}
