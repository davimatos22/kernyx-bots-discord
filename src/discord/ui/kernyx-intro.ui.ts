// Mensagem fixa do canal #como-funciona do servidor do Kernyx: tudo o que o Kex e a Nyx fazem,
// os planos e como começar. Publicada (ou atualizada no lugar) com: npm run como-funciona
import { ButtonStyle } from "discord.js";
import { CID } from "../custom-ids.js";
import type { View } from "../types.js";
import { withCharacter } from "./characters.js";
import { button, card, divider, linkButton, row, text } from "./v2.js";

/** Cores da marca: azul do Kex, ciano da Nyx. */
const KEX_BLUE = 0x3b82f6;
const NYX_CYAN = 0x22d3ee;

interface KernyxIntroInput {
  /** Link do canal dos planos (botão "Ir pra loja"). */
  plansChannelUrl: string;
  /** ID do canal dos planos (para a menção #planos no texto). */
  plansChannelId: string;
}

export function kernyxIntroView(input: KernyxIntroInput): View {
  return {
    components: [
      card(KEX_BLUE, [
        withCharacter(
          "# Sua loja e sua segurança no Discord\n" +
            "O **Kernyx** são dois bots que trabalham juntos no seu servidor:\n" +
            "o **Kex** vende por você e a **Nyx** protege tudo contra golpes e ataques.\n" +
            "Você configura em minutos, sem saber programar.",
          "kex",
          "joinha",
        ),
        divider(),
        text(
          "## 🛒 Kex · a loja que vende sozinha\n" +
            "**Vender**\n" +
            "- Loja com botões: categorias, busca, carrinho e cupom de desconto\n" +
            "- PIX com QR code direto na **sua** chave, sem taxa por venda\n" +
            "- Cada cliente ganha um canal de compra só dele\n" +
            "**Entregar**\n" +
            "- Entrega na hora: chave, código, link, arquivo, texto ou cargo\n" +
            "- Cargo VIP com prazo (30, 90 dias...), com aviso antes de vencer\n" +
            "- Estoque controlado, alerta de estoque baixo e \"me avisa quando voltar\"\n" +
            "**Atender e crescer**\n" +
            "- Tickets de suporte com histórico da conversa\n" +
            "- Avaliações com estrelas publicadas no canal\n" +
            "- Promoções relâmpago, variações (ex.: 30 ou 90 dias) e sorteios\n" +
            "- Ranking de clientes e lembrete de carrinho esquecido\n" +
            "**Controlar**\n" +
            "- Painel de vendas com faturamento e gráfico do período\n" +
            "- Confirma pagamento com 1 clique, reembolsa e reenvia entregas\n" +
            "- Ficha de cada cliente e bloqueio de golpistas\n" +
            "- Backup automático todo dia e na hora que você quiser",
        ),
      ]),
      card(NYX_CYAN, [
        withCharacter(
          "## 🛡️ Nyx · a guarda do servidor\n" +
            "Fica de olho em tudo, o tempo todo, e age antes de virar problema.",
          "nyx",
          "neutra",
        ),
        divider(),
        text(
          "- Verificação com código em imagem: robôs e contas falsas ficam de fora\n" +
            "- Barra contas criadas há pouco tempo (você escolhe quantos dias)\n" +
            "- Boas-vindas com imagem e aviso de quem saiu\n" +
            "- Anti-spam e anti-golpe: links, convites, menções em massa e flood\n" +
            "- Proteção contra ataque: se alguém começar a apagar canais ou cargos, a Nyx tira o poder dele na hora e te avisa\n" +
            "- Cópia de segurança do servidor e restauração com 1 clique\n" +
            "- Moderação com histórico: avisar, castigar, expulsar e banir\n" +
            "- Registro do servidor: mensagens apagadas e editadas, entradas e saídas\n" +
            "- Cargos por botão e trancar o servidor numa emergência",
        ),
      ]),
      card(KEX_BLUE, [
        text(
          "## 💙 Planos · sem fidelidade\n" +
            "🛒 **Kex** · R$ 29,90/mês\n" +
            "🛡️ **Nyx** · R$ 19,90/mês\n" +
            "⭐ **Kex + Nyx** · R$ 39,90/mês · **R$ 9,90 mais barato** que separado",
        ),
        divider(),
        text(
          "### 🚀 Como começar\n" +
            "**1.** Abre um ticket e pede seus **7 dias grátis** (vale pra qualquer plano).\n" +
            "**2.** A gente coloca o bot no seu servidor e deixa tudo configurado.\n" +
            `**3.** Gostou? Compra o plano em <#${input.plansChannelId}> e pronto. Cancela quando quiser.`,
        ),
        row(
          button(CID.ticketOpen(), "Testar 7 dias grátis", ButtonStyle.Success, "🎫"),
          button(CID.shopBrowse, "Ver os planos", ButtonStyle.Primary, "🛍️"),
          linkButton(input.plansChannelUrl, "Ir pra loja", "🛒"),
        ),
      ]),
    ],
  };
}
