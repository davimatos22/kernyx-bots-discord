// Rótulos do painel web, sem emoji (os do Discord continuam com emoji e não mudam). Cada situação tem um
// tom, que vira o pontinho colorido ao lado do texto.
import type { DeliveryType, OrderStatus, StockMode } from "../generated/prisma/client.js";
import { AUDIT_LABELS, type AuditTypeValue } from "../modules/audit/audit.types.js";

export type Tone = "ok" | "warn" | "bad" | "info" | "muted" | "off";

export const ORDER_STATUS: Record<OrderStatus, { text: string; tone: Tone }> = {
  PENDING: { text: "Aguardando pagamento", tone: "muted" },
  WAITING_PAYMENT: { text: "Conferir pagamento", tone: "warn" },
  PAID: { text: "Pago", tone: "info" },
  DELIVERED: { text: "Entregue", tone: "ok" },
  CANCELLED: { text: "Cancelado", tone: "off" },
  EXPIRED: { text: "Expirado", tone: "off" },
  REFUNDED: { text: "Reembolsado", tone: "bad" },
  FAILED: { text: "Pagamento recusado", tone: "bad" },
};

export const DELIVERY: Record<DeliveryType, string> = {
  TEXT: "Texto",
  LINK: "Link",
  KEY: "Chave ou código",
  FILE: "Arquivo",
  MANUAL: "Manual (a equipe entrega)",
  ROLE: "Cargo no servidor",
};

export const STOCK_MODE: Record<StockMode, string> = {
  UNLIMITED: "Ilimitado",
  COUNTER: "Quantidade fixa",
  ITEMS: "Lista de chaves",
};

const TICKET_REASONS: Record<string, string> = {
  payment: "Pagamento ou comprovante",
  delivery: "Problema com a entrega",
  product: "Dúvida sobre um produto",
  other: "Outro assunto",
  activation: "Ativação do plano",
  report: "Denúncia de loja",
};

export function ticketReason(value: string): string {
  return TICKET_REASONS[value] ?? value;
}

export const ACTIVATION_STAGE: Record<string, { text: string; tone: Tone }> = {
  WAITING: { text: "Aguardando preparação", tone: "muted" },
  IN_PROGRESS: { text: "Em processamento", tone: "info" },
  READY: { text: "Pronto para entrega", tone: "info" },
  ACTIVATED: { text: "Ativado", tone: "ok" },
  CANCELLED: { text: "Cancelada", tone: "off" },
};

export const MOD_ACTION: Record<string, string> = {
  WARN: "Aviso",
  TIMEOUT: "Castigo",
  UNTIMEOUT: "Castigo tirado",
  KICK: "Expulsão",
  BAN: "Banimento",
  UNBAN: "Desbanido",
  PURGE: "Mensagens apagadas",
  AUTOMOD: "Moderação automática",
};

/** Tipo do registro sem o emoji do Discord (ex.: "📁 Categoria criada" → "Categoria criada"). */
export function auditLabel(type: string): string {
  const label = AUDIT_LABELS[type as AuditTypeValue];
  return label ? stripEmoji(label) : type;
}

/** Tira emoji e símbolos do começo de um texto do bot (o painel não usa emoji). */
export function stripEmoji(text: string): string {
  return text.replace(/^[^\p{L}\p{N}"“(]+/u, "").trim();
}

/** Quantidade com a palavra no singular ou no plural: "1 pedido", "0 pedidos", "3 pedidos". */
export function plural(n: number, one: string, many: string): string {
  return `${n.toLocaleString("pt-BR")} ${n === 1 ? one : many}`;
}

const CONNECTORS = new Set(["a", "o", "e", "da", "de", "do", "das", "dos", "na", "no"]);

/** Iniciais da loja ou da pessoa: "Loja do João" → "LJ", "Kernyx (loja oficial)" → "KE", "ana" → "AN". */
export function initials(name: string): string {
  const words = name
    .replace(/\([^)]*\)/g, " ")
    .replace(/[^\p{L}\p{N} ]/gu, " ")
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  const main = words.filter((w) => !CONNECTORS.has(w.toLowerCase()));
  const parts = main.length ? main : words;
  const letters = parts.length > 1 ? `${parts[0]![0]}${parts[1]![0]}` : (parts[0] ?? "?").slice(0, 2);
  return letters.toUpperCase();
}

/**
 * Sinal da ficha da central no texto do painel (o bot usa o próprio texto no Discord, que não muda aqui). As
 * palavras suspeitas do sinal "forbidden" vêm do próprio texto do bot, entre parênteses no fim.
 */
export function signalText(signal: { key: string; value: number; text: string }): string {
  const v = signal.value;
  switch (signal.key) {
    case "forbidden": {
      const words = /\(([^)]*)\)$/.exec(signal.text)?.[1];
      return `${plural(v, "produto", "produtos")} à venda com palavras de itens proibidos${words ? ` (${words})` : ""}`;
    }
    case "unconfirmed":
      return `${plural(v, '"Já paguei" não confirmado', '"Já paguei" não confirmados')} pela loja em 7 dias`;
    case "undelivered":
      return `${plural(v, "pedido pago", "pedidos pagos")} há mais de 48 horas sem entrega`;
    case "refunds":
      return `${plural(v, "reembolso", "reembolsos")} em 7 dias`;
    case "pix":
      return `Chave PIX trocada ${plural(v, "vez", "vezes")} em 7 dias`;
    case "reviews":
      return `${plural(v, "avaliação", "avaliações")} com nota 1 ou 2 em 30 dias`;
    default:
      return signal.text;
  }
}

/** Dicas do bot que falam de botões e comandos do Discord, trocadas pelo caminho no painel. */
const DISCORD_HINTS: [RegExp, string][] = [
  [/clique em \*\*📨 Conteúdo\*\* no cartão do produto e escreva o que o cliente recebe/, 'escreva o que o cliente recebe em "O que o cliente recebe", na página do produto'],
  [/clique em \*\*📎 Arquivo\*\* no cartão do produto e envie o arquivo que o cliente recebe/, 'envie o arquivo em "Arquivo que o cliente recebe", na página do produto'],
  [/ \(botão \*\*Cargo\*\*\)/, ' em "Cargo que o cliente ganha", na página do produto'],
  [/\(botão 🟢 Ativar\)/, '(botão "Ativar", em "Situação", na página do produto)'],
  [/Use o botão 🖼️ Foto para enviar a imagem\./, 'Envie a imagem pelo campo "Foto do computador".'],
  [/desative-a com \/admin categoria editar ativo:False\./, 'escolha "Escondida" em "Na loja" e salve.'],
  [/ \(ou use desligar:true\)/, ""],
  [/Use \*\*Verificar pagamento\*\*\./, 'Use "Conferir no Mercado Pago", na página do pedido.'],
];

/**
 * Mensagem do bot (resultado de uma ação) como o painel mostra: sem emoji, sem o negrito do Discord e com as
 * dicas apontando para o painel. A mensagem guardada (e a do Discord) não muda.
 */
export function painelMessage(text: string): string {
  let out = text;
  for (const [pattern, replacement] of DISCORD_HINTS) out = out.replace(pattern, replacement);
  out = out.replace(/\*\*([^*]+)\*\*/g, "$1").replace(/(?:🔒|⚠️|⚠|✅|❌|🎟️)\s*/gu, "");
  return stripEmoji(out).trim();
}
