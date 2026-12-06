// /ajuda e a mensagem de chegada: o que cada bot faz, os comandos e os primeiros passos.
// A Nyx não fala: os textos dela são sempre em terceira pessoa.
import type { View } from "../types.js";
import { withCharacter } from "./characters.js";
import { card, divider, linkButton, row, text } from "./v2.js";

interface SetupStep {
  done: boolean;
  label: string;
  /** Como fazer (aparece só enquanto não foi feito). */
  how: string;
}

export interface HelpInput {
  /** Kex ligado neste bot: os passos da loja. */
  store: { steps: SetupStep[] } | null;
  /** Nyx ligada neste bot: os passos da segurança e o canal de verificação. */
  security: { steps: SetupStep[]; verifyChannelId: string | null } | null;
  /** Quem pediu é da equipe (vê os passos e os comandos de administração). */
  staff: boolean;
  /** Suporte do Kernyx para o dono da loja (null no servidor do próprio Kernyx). */
  supportUrl: string | null;
  /** Denúncia ao Kernyx para quem compra (só nos bots dos clientes do Kernyx). */
  reportUrl?: string | null;
  color: number;
}

function stepsText(steps: SetupStep[]): string {
  return steps.map((s) => (s.done ? `✅ ${s.label}` : `⬜ ${s.label} → ${s.how}`)).join("\n");
}

function storeCustomer(): string {
  return [
    "### 🛒 Para comprar",
    "`/loja` abre a loja · `/produtos` mostra tudo · `/comprar` compra direto",
    "`/carrinho` o seu carrinho · `/meus-pedidos` as suas compras · `/pedido` um pedido pelo código",
    "`/suporte` fala com a equipe · `/fechar` fecha o seu carrinho ou ticket · `/ranking` quem mais comprou",
  ].join("\n");
}

function storeStaff(steps: SetupStep[]): string {
  return [
    "### ⚙️ Primeiros passos da loja",
    stepsText(steps),
    "### 🧰 Comandos da equipe",
    "`/config` canais, cargos, pagamentos, prazos e mensagens",
    "`/admin produto` produtos (foto, estoque, anúncio e promoção) · `/admin categoria` · `/admin cupom` · `/admin estoque` · `/admin cliente`",
    "`/painel` vendas, pendências e planilha · `/sorteio` sorteios · `/pedido` acha um pedido pelo código",
  ].join("\n");
}

function securityCustomer(verifyChannelId: string | null): string {
  return [
    "### 🔐 Para entrar no servidor",
    `Clique em **Verificar-me**${verifyChannelId ? ` em <#${verifyChannelId}>` : " no canal de verificação"} e digite o código da imagem.`,
  ].join("\n");
}

function securityStaff(steps: SetupStep[]): string {
  return [
    "### ⚙️ Primeiros passos da segurança",
    stepsText(steps),
    "### 🧰 Comandos da equipe",
    "`/seguranca ver` mostra o que falta · `/seguranca backup` cópia do servidor · `/seguranca cargos` cargos por botão · `/seguranca trancar` fecha a entrada numa invasão",
    "`/moderar` avisar, castigo, expulsar, banir, limpar e histórico",
  ].join("\n");
}

function sections(input: HelpInput): string[] {
  const parts: string[] = [];
  if (input.store) parts.push(input.staff ? storeStaff(input.store.steps) : storeCustomer());
  if (input.security) parts.push(input.staff ? securityStaff(input.security.steps) : securityCustomer(input.security.verifyChannelId));
  return parts;
}

function footer(input: HelpInput, note: string) {
  return [
    divider(),
    text(note),
    input.staff && input.supportUrl ? row(linkButton(input.supportUrl, "Falar com o Kernyx", "💬")) : null,
  ];
}

/** Resposta do /ajuda: o cliente vê como comprar ou entrar; a equipe vê os passos e os comandos. */
export function helpView(input: HelpInput): View {
  const header = input.store
    ? withCharacter(
        `## Oi! Eu sou o Kex\n${input.security ? "Cuido da loja e da segurança deste servidor." : "Cuido da loja deste servidor."}`,
        "kex",
        "piscando",
      )
    : withCharacter("## 🛡️ Nyx\nA Nyx cuida da segurança deste servidor.", "nyx", "neutra");
  return {
    components: [
      card(input.color, [
        header,
        ...sections(input).map((part) => text(part)),
        ...footer(
          input,
          input.staff
            ? "-# Os passos marcados com ✅ já estão prontos."
            : "-# Precisa de ajuda com uma compra? Use `/suporte`." +
                (input.store && input.reportUrl
                  ? `\n-# Problema sério com esta loja (golpe, pagamento sem entrega)? [Denuncie ao Kernyx](${input.reportUrl}).`
                  : ""),
        ),
      ]),
    ],
  };
}

/** Mensagem privada ao dono do servidor quando o bot acaba de entrar. */
export function introView(guildName: string, input: HelpInput): View {
  const staffInput = { ...input, staff: true };
  const header = input.store
    ? withCharacter(
        `## Oi! Acabei de chegar no **${guildName}**\nSou o Kex e vou cuidar da loja. Em poucos minutos ela está pronta para vender.`,
        "kex",
        "comemorando",
      )
    : withCharacter(`## 🛡️ A Nyx chegou no **${guildName}**\nEla vai proteger o servidor. Em poucos minutos fica tudo ligado.`, "nyx", "neutra");
  return {
    components: [
      card(input.color, [
        header,
        text(
          `### 1. Antes de tudo\nEm **Configurações do servidor → Cargos**, arraste ${input.store ? "o meu cargo" : "o cargo da Nyx"} para **perto do topo** (acima dos cargos que ${input.store ? "eu vou dar" : "ela vai dar"}, como VIP e Verificado).`,
        ),
        ...sections(staffInput).map((part) => text(part)),
        ...footer(staffInput, "-# Esta mensagem foi para você porque é o dono do servidor. No servidor, `/ajuda` mostra isto de novo com o que já ficou pronto."),
      ]),
    ],
  };
}
