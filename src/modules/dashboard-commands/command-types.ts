// Ações que o painel web pode pedir ao bot de uma loja. Cada uma diz: quem pode (equipe ou admin),
// se é uma decisão sobre um pedido (ninguém decide o próprio; dinheiro do Mercado Pago só admin), qual
// bot executa (Kex = loja, Nyx = segurança) e os dados aceitos (validados no painel E no bot, com as
// mesmas regras dos formulários do Discord).
import { z } from "zod";
import {
  MAX_COUPON_DAYS,
  MAX_DELIVERY_FILE_BYTES,
  MAX_KEYS_FILE_BYTES,
  MAX_ORDER_EXPIRATION_MINUTES,
  MAX_REMINDER_MINUTES,
  MIN_ORDER_EXPIRATION_MINUTES,
  MIN_REMINDER_MINUTES,
} from "../../config/constants.js";
import { isAppError, ValidationError } from "../../lib/errors.js";
import { ACTIVATION_STAGES, MAX_ACTIVATION_NOTE } from "../activations/activation.service.js";
import { isPixKeyType, normalizeMerchantCity, normalizeMerchantName, normalizePixKey } from "../payments/pix-key.js";
import {
  resolveStockMode,
  validateDescription,
  validateImageUrl,
  validateName,
  validatePrice,
  validateStockCount,
} from "../products/product.validation.js";
import type { StaffLevel } from "../staff/staff-access.js";
import { SUSPENSION_REASON_MAX, SUSPENSION_REASON_MIN } from "../tenants/tenant-suspension.js";

const id = z.string().regex(/^[a-z0-9]{8,40}$/, "Identificador inválido.");
const discordId = z.string().regex(/^\d{17,20}$/, "ID do Discord inválido.");
const tenantId = z.string().regex(/^[a-z0-9][a-z0-9-]{1,28}[a-z0-9]$/, "Loja inválida.");
const reason = z
  .string()
  .trim()
  .max(200, "Use até 200 caracteres.")
  .transform((v) => v || null)
  .nullable()
  .optional();
/** Texto opcional: vazio vira null. */
const optionalText = (max: number, message: string) =>
  z
    .string()
    .max(max, message)
    .transform((v) => v.trim() || null)
    .nullable();
const int = (min: number, max: number, message: string) => z.number({ error: message }).int(message).min(min, message).max(max, message);

/** Usa a regra que o bot já tem (a mesma mensagem de erro do Discord). */
function rule<T, U>(schema: z.ZodType<T>, check: (value: T) => U) {
  return schema.transform((value, ctx) => {
    try {
      return check(value);
    } catch (err) {
      ctx.addIssue({ code: "custom", message: isAppError(err) ? err.userMessage : "Valor inválido." });
      return z.NEVER;
    }
  });
}

/** Arquivo lido pelo navegador (base64). O tamanho é conferido de novo depois de decodificar. */
const base64 = (maxBytes: number, message: string) =>
  z
    .string()
    .max(Math.ceil((maxBytes * 4) / 3) + 4, message)
    .regex(/^[A-Za-z0-9+/]+={0,2}$/, "Arquivo inválido. Escolha o arquivo de novo.");
export const MAX_PANEL_PHOTO_BYTES = 5 * 1024 * 1024;

interface CommandDefinition<T extends z.ZodType> {
  /** Nome curto, para o registro e a tela de acompanhamento. */
  label: string;
  level: StaffLevel;
  module: "loja" | "seguranca";
  payload: T;
  /** Decisão sobre um pedido (o campo orderId do payload): o dono do pedido não decide; `money` = MP só admin. */
  decision?: { money: boolean };
  /**
   * Os dados levam conteúdo de entrega, chaves, arquivos ou a chave PIX: assim que o bot termina (ou o
   * comando vence), a fila apaga esse conteúdo e guarda só os ids.
   */
  secret?: boolean;
  /** Formulário com arquivo (corpo maior, no endereço /acao/envio). */
  upload?: boolean;
  /**
   * Só da central do Kernyx (operador): o painel só aceita de quem está em PAINEL_OPERADORES, e só o bot
   * da central executa (TENANT_ID=kernyx).
   */
  central?: boolean;
  /**
   * Link que o bot devolve no fim e de onde ele pode ser: "discord" = uma mensagem do Discord (anúncio,
   * painel da loja); "mp-connect" = a página /mp/conectar do site do Kernyx. Esse é pessoal (o token leva
   * quem pediu): só quem pediu vê o link, nem outro admin da loja. Sem isto, o painel não mostra link.
   */
  link?: "discord" | "mp-connect";
}

function define<T extends z.ZodType>(def: CommandDefinition<T>): CommandDefinition<T> {
  return def;
}

const orderOnly = z.object({ orderId: id });
const productOnly = z.object({ productId: id });
const productName = rule(z.string().max(200, "O nome do produto deve ter de 2 a 80 caracteres."), validateName);
const price = rule(z.number({ error: "Preço inválido. Exemplos válidos: 19,90 · 19.90 · R$ 1.234,56" }), validatePrice);
const deliveryType = z.enum(["TEXT", "LINK", "KEY", "FILE", "MANUAL", "ROLE"], { error: "Escolha como o cliente recebe." });
const stockMode = z.enum(["UNLIMITED", "COUNTER", "ITEMS"], { error: "Escolha o tipo de estoque." });
/** Canal/cargo de uma configuração: o ID, null = remover; ausente = não mexer. */
const settingRef = discordId.nullable().optional();

const categoryFields = {
  name: z.string().max(100, "O nome da categoria deve ter de 1 a 50 caracteres."),
  description: optionalText(400, "A descrição da categoria pode ter no máximo 200 caracteres."),
  emoji: optionalText(64, "Emoji inválido."),
  position: int(0, 999, "A posição deve ser um número de 0 a 999."),
};

export const COMMANDS = {
  // Pedidos, tickets, clientes e avaliações (equipe).
  "order.approve": define({ label: "Confirmar pagamento", level: "staff", module: "loja", payload: orderOnly, decision: { money: false } }),
  "order.reject": define({ label: "Recusar pagamento", level: "staff", module: "loja", payload: orderOnly, decision: { money: false } }),
  "order.delivered": define({ label: "Marcar como entregue", level: "staff", module: "loja", payload: orderOnly, decision: { money: false } }),
  "order.resend": define({ label: "Reenviar entrega", level: "staff", module: "loja", payload: orderOnly }),
  "order.recover": define({ label: "Recuperar pedido", level: "staff", module: "loja", payload: orderOnly, decision: { money: true } }),
  "order.refund": define({
    label: "Reembolsar",
    level: "admin",
    module: "loja",
    payload: z.object({ orderId: id, reason, restock: z.boolean() }),
    decision: { money: true },
  }),
  "order.check": define({ label: "Conferir no Mercado Pago", level: "staff", module: "loja", payload: orderOnly }),
  "ticket.claim": define({ label: "Assumir ticket", level: "staff", module: "loja", payload: z.object({ ticketId: id }) }),
  "ticket.close": define({ label: "Fechar ticket", level: "staff", module: "loja", payload: z.object({ ticketId: id }) }),
  "customer.block": define({
    label: "Bloquear cliente",
    level: "staff",
    module: "loja",
    payload: z.object({ discordId, reason }),
  }),
  "customer.unblock": define({ label: "Desbloquear cliente", level: "staff", module: "loja", payload: z.object({ discordId }) }),
  "review.hide": define({ label: "Ocultar avaliação", level: "staff", module: "loja", payload: z.object({ reviewId: id }) }),

  // Produtos (admin).
  "product.create": define({
    label: "Criar produto",
    level: "admin",
    module: "loja",
    payload: rule(z.object({ name: productName, priceCents: price, categoryId: id, deliveryType, stockMode }), (p) => ({
      ...p,
      stockMode: resolveStockMode(p.deliveryType, p.stockMode),
    })),
  }),
  "product.update": define({
    label: "Alterar produto",
    level: "admin",
    module: "loja",
    payload: z.object({ productId: id, name: productName, priceCents: price, categoryId: id }),
  }),
  "product.active": define({ label: "Ativar ou desativar produto", level: "admin", module: "loja", payload: z.object({ productId: id, active: z.boolean() }) }),
  "product.description": define({
    label: "Alterar descrição",
    level: "admin",
    module: "loja",
    payload: z.object({ productId: id, description: rule(z.string().max(4000, "A descrição pode ter no máximo 2000 caracteres.").nullable(), validateDescription) }),
  }),
  "product.content": define({
    label: "Alterar conteúdo de entrega",
    level: "admin",
    module: "loja",
    secret: true,
    payload: z.object({ productId: id, content: z.string().trim().min(1, "Escreva o que o cliente recebe.").max(4000, "O texto de entrega deve ter de 1 a 3500 caracteres.") }),
  }),
  "product.photo": define({
    label: "Trocar foto",
    level: "admin",
    module: "loja",
    secret: true,
    upload: true,
    payload: z.object({
      productId: id,
      photo: z
        .object({
          contentType: z.enum(["image/png", "image/jpeg", "image/gif", "image/webp"], { error: "A foto precisa ser uma imagem PNG, JPG, GIF ou WEBP." }),
          data: base64(MAX_PANEL_PHOTO_BYTES, "A foto pode ter no máximo 5 MB."),
        }, { error: "Foto inválida. Escolha a foto de novo." })
        .nullable(),
      url: rule(z.string().max(2000, "A imagem precisa ser um link que começa com https://").nullable(), validateImageUrl),
    }),
  }),
  "product.file": define({
    label: "Trocar arquivo de entrega",
    level: "admin",
    module: "loja",
    secret: true,
    upload: true,
    payload: z.object({
      productId: id,
      file: z.object({
        name: z.string().trim().min(1, "Envie um arquivo.").max(100, "O nome do arquivo pode ter até 100 caracteres."),
        contentType: z.string().max(100).nullable(),
        data: base64(MAX_DELIVERY_FILE_BYTES, `O arquivo pode ter no máximo ${Math.floor(MAX_DELIVERY_FILE_BYTES / 1024 / 1024)} MB.`),
      }, { error: "Escolha o arquivo que o cliente recebe (o navegador precisa estar com o JavaScript ligado)." }),
    }),
  }),
  "product.role": define({
    label: "Cargo do produto",
    level: "admin",
    module: "loja",
    payload: z.object({ productId: id, roleId: discordId, days: int(1, 3650, 'O prazo deve ser de 1 a 3650 dias (ou vazio para "para sempre").').nullable() }),
  }),
  "product.promo": define({
    label: "Promoção relâmpago",
    level: "admin",
    module: "loja",
    payload: z.object({
      productId: id,
      promo: z.object({ priceCents: price, hours: int(1, 720, "A promoção pode durar de 1 a 720 horas (30 dias).") }).nullable(),
    }),
  }),
  "product.variants": define({
    label: "Variações do produto",
    level: "admin",
    module: "loja",
    payload: z.object({ productId: id, variantIds: z.array(id).max(25, "Escolha até 25 variações.") }),
  }),
  "product.archive": define({ label: "Remover produto", level: "admin", module: "loja", payload: productOnly }),
  "product.announce": define({
    label: "Anunciar produto",
    level: "admin",
    module: "loja",
    link: "discord",
    payload: z.object({ productId: id, channelId: discordId, mention: z.enum(["everyone", "here"]).nullable() }),
  }),

  // Estoque, categorias e cupons (admin).
  "stock.count": define({
    label: "Definir estoque",
    level: "admin",
    module: "loja",
    payload: z.object({ productId: id, count: rule(z.number({ error: "Digite só números (ex.: 10)." }), validateStockCount) }),
  }),
  "stock.keys": define({
    label: "Adicionar chaves",
    level: "admin",
    module: "loja",
    secret: true,
    upload: true,
    payload: z.object({
      productId: id,
      keys: z.string().trim().min(1, "Cole as chaves (uma por linha) ou escolha um arquivo .txt.").max(MAX_KEYS_FILE_BYTES, "Envie no máximo 1 MB de chaves por vez. Divida em partes."),
    }),
  }),
  "category.create": define({ label: "Criar categoria", level: "admin", module: "loja", payload: z.object(categoryFields) }),
  "category.update": define({
    label: "Alterar categoria",
    level: "admin",
    module: "loja",
    payload: z.object({ categoryId: id, ...categoryFields, active: z.boolean() }),
  }),
  "category.delete": define({ label: "Apagar categoria", level: "admin", module: "loja", payload: z.object({ categoryId: id }) }),
  "coupon.create": define({
    label: "Criar cupom",
    level: "admin",
    module: "loja",
    payload: z.object({
      code: z.string().max(40, "🎟️ Esse código não é válido: use de 3 a 20 letras, números, - ou _ (ex.: BEMVINDO10)."),
      type: z.enum(["PERCENT", "FIXED"], { error: "Escolha o tipo de desconto." }),
      value: int(1, 100_000_00, "O valor do desconto deve ser maior que zero."),
      minOrderCents: int(0, 100_000_00, "Valor mínimo inválido."),
      maxUses: int(1, 1_000_000, "O limite de usos deve ser um número maior que zero.").nullable(),
      perUserLimit: int(1, 1000, "O limite por cliente deve ser um número maior que zero.").nullable(),
      validDays: int(1, MAX_COUPON_DAYS, `A validade deve ser de 1 a ${MAX_COUPON_DAYS} dias.`).nullable(),
    }),
  }),
  "coupon.active": define({ label: "Ligar ou desligar cupom", level: "admin", module: "loja", payload: z.object({ couponId: id, active: z.boolean() }) }),
  "coupon.delete": define({ label: "Apagar cupom", level: "admin", module: "loja", payload: z.object({ couponId: id }) }),

  // Configurações (admin). Canal/cargo: ID = trocar, null = remover, ausente = não mexer.
  "settings.channels": define({
    label: "Canais da loja",
    level: "admin",
    module: "loja",
    payload: z.object({ storeChannelId: settingRef, logChannelId: settingRef, reviewsChannelId: settingRef }),
  }),
  "settings.roles": define({
    label: "Cargos da loja",
    level: "admin",
    module: "loja",
    payload: z.object({ adminRoleId: settingRef, supportRoleId: settingRef, customerRoleId: settingRef }),
  }),
  "settings.tickets": define({
    label: "Tickets",
    level: "admin",
    module: "loja",
    payload: z.object({ ticketCategoryId: settingRef, ticketInactivityHours: int(0, 720, "Horas de inatividade: de 0 a 720.").optional() }),
  }),
  "settings.carts": define({
    label: "Canais de carrinho e de pedido",
    level: "admin",
    module: "loja",
    payload: z.object({ cartCategoryId: settingRef, orderCategoryId: settingRef }),
  }),
  "settings.orders": define({
    label: "Prazos dos pedidos",
    level: "admin",
    module: "loja",
    payload: z.object({
      orderExpirationMinutes: int(MIN_ORDER_EXPIRATION_MINUTES, MAX_ORDER_EXPIRATION_MINUTES, `Prazo para pagar: de ${MIN_ORDER_EXPIRATION_MINUTES} a ${MAX_ORDER_EXPIRATION_MINUTES} minutos.`),
      reminderMinutesBefore: int(MIN_REMINDER_MINUTES, MAX_REMINDER_MINUTES, `Aviso antes de expirar: de ${MIN_REMINDER_MINUTES} a ${MAX_REMINDER_MINUTES} minutos.`),
      paymentAlertMinutes: int(0, 1440, "Lembrete da conferência: de 0 a 1440 minutos."),
      paymentTimeoutHours: int(0, 720, "Limite da conferência: de 0 a 720 horas."),
      cartReminderHours: int(0, 168, "Lembrete do carrinho: de 0 a 168 horas."),
    }),
  }),
  "settings.messages": define({
    label: "Mensagens da loja",
    level: "admin",
    module: "loja",
    payload: z.object({
      storeTitle: z.string().trim().min(1, "Título e descrição são obrigatórios.").max(256, "O título pode ter até 256 caracteres."),
      storeDescription: z.string().trim().min(1, "Título e descrição são obrigatórios.").max(2000, "A descrição pode ter até 2000 caracteres."),
      storeFooter: optionalText(2048, "O rodapé pode ter até 2048 caracteres."),
      storeColor: z
        .string()
        .trim()
        .transform((v) => (v.startsWith("#") ? v : `#${v}`).toUpperCase())
        .pipe(z.string().regex(/^#[0-9A-F]{6}$/, "Cor inválida. Use o formato #RRGGBB, por exemplo #5865F2.")),
      storeImageUrl: rule(z.string().max(2000, "A imagem precisa ser um link que começa com https://").nullable(), validateImageUrl),
    }),
  }),
  "store.publishPanel": define({ label: "Publicar o painel da loja", level: "admin", module: "loja", link: "discord", payload: z.object({}) }),
  "payment.pix": define({
    label: "Chave PIX",
    level: "admin",
    module: "loja",
    secret: true,
    payload: rule(
      z.object({ type: z.string().max(20), key: z.string().max(120, "Chave PIX longa demais."), name: z.string().max(80), city: z.string().max(60) }),
      (p) => {
        if (!isPixKeyType(p.type)) throw new ValidationError("Escolha o tipo da chave.");
        return { type: p.type, key: normalizePixKey(p.type, p.key), name: normalizeMerchantName(p.name), city: normalizeMerchantCity(p.city) };
      },
    ),
  }),
  "payment.mode": define({
    label: "Modo de pagamento",
    level: "admin",
    module: "loja",
    payload: z.object({ mode: z.enum(["pix_manual", "mercado_pago"], { error: "Opção inválida." }) }),
  }),
  "payment.connect": define({ label: "Link para conectar o Mercado Pago", level: "admin", module: "loja", link: "mp-connect", payload: z.object({}) }),

  // Segurança do servidor (Nyx, admin). Ausente = não mexer.
  "security.settings": define({
    label: "Segurança do servidor",
    level: "admin",
    module: "seguranca",
    payload: z.object({
      verifyMinAccountDays: int(0, 365, "Idade mínima da conta: de 0 a 365 dias.").optional(),
      verifyRaidLimit: int(0, 200, "Limite de ataque: de 0 a 200 por minuto.").optional(),
      welcomeChannelId: settingRef,
      welcomeGeneralChannelId: settingRef,
      welcomeLeave: z.boolean().optional(),
      welcomeMessage: optionalText(500, "O texto das boas-vindas pode ter até 500 caracteres.").optional(),
      serverLogChannelId: settingRef,
      antinukeEnabled: z.boolean().optional(),
      antinukeLimit: int(2, 50, "Proteção contra nuke: de 2 a 50 ações por minuto.").optional(),
      automodEnabled: z.boolean().optional(),
      automodLinks: z.enum(["off", "invites", "all"], { error: "Opção de links inválida." }).optional(),
      automodScam: z.boolean().optional(),
      automodSpam: z.boolean().optional(),
      automodMentionLimit: int(0, 50, "Menções: de 0 a 50.").optional(),
      automodTimeoutMinutes: int(0, 10_080, "Castigo: de 0 a 10080 minutos (7 dias).").optional(),
      modWarnLimit: int(0, 20, "Avisos para castigo: de 0 a 20.").optional(),
    }),
  }),

  // Central do Kernyx (operador).
  "tenant.suspend": define({
    label: "Suspender loja",
    level: "admin",
    module: "loja",
    central: true,
    payload: z.object({
      tenantId,
      reason: z
        .string()
        .trim()
        .min(SUSPENSION_REASON_MIN, `Escreva o motivo com ${SUSPENSION_REASON_MIN} a ${SUSPENSION_REASON_MAX} caracteres.`)
        .max(SUSPENSION_REASON_MAX, `Escreva o motivo com ${SUSPENSION_REASON_MIN} a ${SUSPENSION_REASON_MAX} caracteres.`),
    }),
  }),
  "tenant.reinstate": define({ label: "Reativar loja", level: "admin", module: "loja", central: true, payload: z.object({ tenantId }) }),
  "activation.stage": define({
    label: "Etapa da ativação",
    level: "staff",
    module: "loja",
    central: true,
    payload: z.object({ orderId: id, stage: z.enum(ACTIVATION_STAGES as [string, ...string[]], { error: "Etapa inválida." }) }),
  }),
  "activation.note": define({
    label: "Observação da ativação",
    level: "staff",
    module: "loja",
    central: true,
    payload: z.object({ orderId: id, note: z.string().max(MAX_ACTIVATION_NOTE, `A observação pode ter no máximo ${MAX_ACTIVATION_NOTE} caracteres.`) }),
  }),
} as const;

export type CommandType = keyof typeof COMMANDS;
export type CommandPayload<T extends CommandType> = z.output<(typeof COMMANDS)[T]["payload"]>;

export function isCommandType(value: string): value is CommandType {
  return Object.hasOwn(COMMANDS, value);
}

/** Valida os dados de um comando. Erro → mensagem simples (a primeira que o zod achar). */
export function parseCommandPayload<T extends CommandType>(type: T, raw: unknown): { ok: true; payload: CommandPayload<T> } | { ok: false; message: string } {
  const parsed = COMMANDS[type].payload.safeParse(raw);
  if (parsed.success) return { ok: true, payload: parsed.data as CommandPayload<T> };
  return { ok: false, message: parsed.error.issues[0]?.message ?? "Dados inválidos." };
}

/** Tipos cujos dados a fila apaga depois de usar. */
export const SECRET_COMMAND_TYPES = (Object.keys(COMMANDS) as CommandType[]).filter((t) => (COMMANDS[t] as { secret?: boolean }).secret);

/** O que fica guardado de um comando com conteúdo sensível depois de usado: só os ids. */
export function redactPayload(type: string, payload: unknown): Record<string, string | boolean> | null {
  if (!isCommandType(type) || !(COMMANDS[type] as { secret?: boolean }).secret) return null;
  const kept: Record<string, string | boolean> = { removido: true };
  if (payload && typeof payload === "object") {
    for (const [key, value] of Object.entries(payload)) if (key.endsWith("Id") && typeof value === "string") kept[key] = value;
  }
  return kept;
}
