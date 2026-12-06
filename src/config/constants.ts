// Limites e regras fixas do sistema. Ajuste aqui se precisar.

/** Quantidade máxima de produtos diferentes no carrinho. */
export const MAX_CART_ITEMS = 10;
/** Quantidade máxima de unidades de um mesmo produto por pedido. */
export const MAX_QTY_PER_ITEM = 10;
/** Pedidos em aberto (aguardando pagamento) permitidos por cliente ao mesmo tempo. */
export const MAX_OPEN_ORDERS_PER_USER = 2;

/** Prazo para o cliente pagar o PIX (minutos). Depois disso o pedido expira e o estoque volta. */
export const MIN_ORDER_EXPIRATION_MINUTES = 30;
/** Prazo padrão: 3 horas (dá tempo de o cliente pagar com calma). */
export const DEFAULT_ORDER_EXPIRATION_MINUTES = 180;
export const MAX_ORDER_EXPIRATION_MINUTES = 1440;
export const MIN_REMINDER_MINUTES = 1;
export const MAX_REMINDER_MINUTES = 120;
/** Lembrete padrão: 30 minutos antes de o pedido expirar. */
export const DEFAULT_REMINDER_MINUTES = 30;

/** Preço: mínimo R$ 0,01 e máximo R$ 100.000,00 (em centavos). */
export const MIN_PRICE_CENTS = 1;
export const MAX_PRICE_CENTS = 10_000_000;

/** Produtos e categorias por página na vitrine (cada um vira um "cartão" com botão). */
export const PRODUCTS_PER_PAGE = 8;
export const CATEGORIES_PER_PAGE = 8;
/** Resultados mostrados na busca de produtos. */
export const SEARCH_RESULTS_LIMIT = 8;
/** Abaixo (ou igual) a isso, o estoque é considerado baixo e a equipe é avisada. */
export const LOW_STOCK_THRESHOLD = 3;
/** Pedidos mostrados em "Meus pedidos". */
export const ORDERS_LIST_LIMIT = 10;

/** Chaves/códigos de estoque. */
export const MAX_KEYS_PER_BATCH = 5000;
/** Arquivo .txt de chaves enviado pelo formulário. */
export const MAX_KEYS_FILE_BYTES = 1024 * 1024;
export const MAX_KEY_LENGTH = 500;

/** Proteção contra cliques repetidos (milissegundos). */
export const INTERACTION_COOLDOWN_MS = 600;
export const CHECKOUT_COOLDOWN_MS = 5_000;

/** Fuso horário usado nas estatísticas ("hoje", gráfico por dia). */
export const STORE_TIMEZONE = "America/Sao_Paulo";

/** Cupons: tamanho do código e limites. */
export const COUPON_CODE_MIN = 3;
export const COUPON_CODE_MAX = 20;
export const MAX_COUPON_DAYS = 365;

/** Tickets abertos ao mesmo tempo por cliente. */
export const MAX_OPEN_TICKETS_PER_USER = 1;
/** Segundos até o canal do ticket ser apagado depois de fechado. */
export const TICKET_DELETE_DELAY_SECONDS = 10;
/** Mensagens salvas no histórico do ticket. */
export const TICKET_TRANSCRIPT_LIMIT = 500;

/** Horas entre o aviso de inatividade e o fechamento automático do ticket. */
export const TICKET_INACTIVITY_GRACE_HOURS = 12;

/** Minutos entre a entrega do pedido e o canal de carrinho ser apagado. */
export const CART_CHANNEL_CLOSE_AFTER_DELIVERY_MINUTES = 60;
/** Depois do "Confirmar e pagar", o pedido segue no canal do pedido e o canal de carrinho fecha sozinho. */
export const CART_CHANNEL_CLOSE_AFTER_CHECKOUT_MINUTES = 5;
/** Pedido cancelado, vencido, recusado ou reembolsado: o canal do pedido fecha depois disso. */
export const ORDER_CHANNEL_CLOSE_AFTER_FINISHED_MINUTES = 10;
/** Horas sem uso (e sem pedido em andamento) até o canal de carrinho ser apagado. */
export const CART_CHANNEL_IDLE_HOURS = 3;

/** Comprovante de pagamento: tamanho máximo (bytes). */
export const MAX_PROOF_BYTES = 8 * 1024 * 1024;
/** Arquivo entregue ao cliente: tamanho máximo (bytes). Limite seguro para o Discord. */
export const MAX_DELIVERY_FILE_BYTES = 8 * 1024 * 1024;

/** Avaliações: tamanho máximo do comentário. */
export const MAX_REVIEW_COMMENT = 500;

/** Servidor do Kernyx, onde os donos de loja pedem ajuda (aparece no /ajuda dos clientes). */
export const KERNYX_SUPPORT_URL = "https://discord.gg/qVUznn8JqM";

/** Loja oficial do Kernyx: prazo (horas corridas, depois da confirmação do pagamento) para ativar um plano. */
export const PLAN_ACTIVATION_HOURS = 72;
/** Alertas internos de ativação de plano: horas restantes em que a equipe é avisada. */
export const PLAN_ACTIVATION_ALERT_HOURS = [24, 12, 3] as const;
