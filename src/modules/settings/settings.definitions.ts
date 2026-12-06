// Definição de todas as configurações editáveis pelo /config.
// Cada uma tem um validador e um valor padrão.
import { z } from "zod";
import {
  DEFAULT_ORDER_EXPIRATION_MINUTES,
  DEFAULT_REMINDER_MINUTES,
  MAX_ORDER_EXPIRATION_MINUTES,
  MAX_REMINDER_MINUTES,
  MIN_ORDER_EXPIRATION_MINUTES,
  MIN_REMINDER_MINUTES,
} from "../../config/constants.js";

const snowflake = z.string().regex(/^\d{17,20}$/).nullable();

export const settingsSchema = z.object({
  storeChannelId: snowflake.default(null),
  storePanelMessageId: snowflake.default(null),
  logChannelId: snowflake.default(null),
  ticketCategoryId: snowflake.default(null),
  /** Categoria onde cada cliente ganha um canal privado para comprar. null = compras em mensagens privadas. */
  cartCategoryId: snowflake.default(null),
  /**
   * Categoria dos canais de pedido (pagamento, "Já paguei" e entrega), separada dos carrinhos. null = os
   * canais de pedido ficam na categoria dos carrinhos. Só vale com os canais de carrinho ligados.
   */
  orderCategoryId: snowflake.default(null),
  reviewsChannelId: snowflake.default(null),

  // Segurança: verificação de membros (captcha).
  verifyChannelId: snowflake.default(null),
  verifyPanelMessageId: snowflake.default(null),
  verifiedRoleId: snowflake.default(null),
  /** Contas mais novas que isso (em dias) não conseguem se verificar. 0 = sem limite. */
  verifyMinAccountDays: z.number().int().min(0).max(365).default(7),
  /** Verificações por minuto que disparam o trancamento automático (ataque). 0 = desligado. */
  verifyRaidLimit: z.number().int().min(0).max(200).default(15),
  /** Verificação trancada até esta data (ISO). null = aberta. */
  verifyLockedUntil: z.string().nullable().default(null),

  // Segurança: boas-vindas.
  /** Canal onde a Nyx recebe quem chega (e avisa quem saiu). null = desligado. */
  welcomeChannelId: snowflake.default(null),
  /** Canal onde sai o "chegou" depois que a pessoa se verifica (ex.: #geral). */
  welcomeGeneralChannelId: snowflake.default(null),
  /** Avisar no canal de boas-vindas quando alguém sai do servidor. */
  welcomeLeave: z.boolean().default(true),
  /** Texto extra na mensagem de boas-vindas (ex.: "Lê as regras em #regras"). */
  welcomeMessage: z.string().max(500).nullable().default(null),

  /** Canal do registro do servidor (mensagens apagadas/editadas, entradas, cargos, banimentos). null = desligado. */
  serverLogChannelId: snowflake.default(null),

  // Segurança: proteção contra "nuke" (alguém apagando o servidor).
  antinukeEnabled: z.boolean().default(false),
  /** Ações destrutivas (apagar canal/cargo, banir, expulsar) por minuto que disparam a proteção. */
  antinukeLimit: z.number().int().min(2).max(50).default(3),
  /**
   * IDs dos bots da Kernyx neste servidor (Kex, Nyx): nunca são tratados como ataque. Sem limite de
   * tamanho: só os próprios bots gravam, e uma lista "grande demais" seria lida como vazia, o que faria
   * o anti-ataque punir os bots.
   */
  kernyxBotIds: z.array(z.string().regex(/^[0-9]{17,20}$/)).default([]),

  // Segurança: moderação automática.
  automodEnabled: z.boolean().default(false),
  /** Links: "off" libera tudo, "invites" bloqueia convites de outros servidores, "all" bloqueia qualquer link. */
  automodLinks: z.enum(["off", "invites", "all"]).default("invites"),
  /** Apagar golpes (sites falsos, "Nitro grátis"). */
  automodScam: z.boolean().default(true),
  /** Apagar flood (rajadas e mensagens repetidas). */
  automodSpam: z.boolean().default(true),
  /** Menções numa mensagem que contam como spam. 0 = desligado. */
  automodMentionLimit: z.number().int().min(0).max(50).default(5),
  /** Cargos que podem mandar links e convites (ex.: Parceiro). */
  automodAllowedRoleIds: z.array(z.string().regex(/^\d{17,20}$/)).max(25).default([]),
  /** Canais onde links e convites são liberados (ex.: #parcerias). */
  automodAllowedChannelIds: z.array(z.string().regex(/^\d{17,20}$/)).max(25).default([]),
  /** Castigo (minutos) para golpe, flood e menções em massa. 0 = só apaga. */
  automodTimeoutMinutes: z.number().int().min(0).max(10_080).default(10),
  /** Avisos (em 30 dias) que viram castigo automático. 0 = desligado. */
  modWarnLimit: z.number().int().min(0).max(20).default(3),
  /** Duração (minutos) desse castigo automático. */
  modWarnTimeoutMinutes: z.number().int().min(1).max(40_320).default(60),
  adminRoleId: snowflake.default(null),
  /** Cargo dado a quem recebe a primeira entrega (cliente da loja). */
  customerRoleId: snowflake.default(null),
  /** Horas até lembrar quem esqueceu itens no carrinho. 0 = não lembrar. */
  cartReminderHours: z.number().int().min(0).max(168).default(2),
  supportRoleId: snowflake.default(null),

  orderExpirationMinutes: z
    .number()
    .int()
    .min(MIN_ORDER_EXPIRATION_MINUTES)
    .max(MAX_ORDER_EXPIRATION_MINUTES)
    .default(DEFAULT_ORDER_EXPIRATION_MINUTES),
  reminderMinutesBefore: z
    .number()
    .int()
    .min(MIN_REMINDER_MINUTES)
    .max(MAX_REMINDER_MINUTES)
    .default(DEFAULT_REMINDER_MINUTES),
  /** Minutos que um "Já paguei" pode esperar antes de a equipe ser lembrada (0 = não lembrar). */
  paymentAlertMinutes: z.number().int().min(0).max(1440).default(30),
  /** Horas até um "Já paguei" sem conferência ser cancelado e o estoque voltar (0 = nunca). */
  paymentTimeoutHours: z.number().int().min(0).max(720).default(48),
  /** Horas sem mensagens até o ticket receber o aviso de fechamento (0 = nunca fechar sozinho). */
  ticketInactivityHours: z.number().int().min(0).max(720).default(48),

  storeTitle: z.string().min(1).max(256).default("Loja"),
  storeDescription: z
    .string()
    .min(1)
    .max(2000)
    .default("Escolhe o que quiser, paga no PIX e recebe aqui mesmo no Discord assim que o pagamento é confirmado."),
  storeFooter: z.string().max(2048).nullable().default(null),
  storeColor: z
    .string()
    .regex(/^#[0-9A-Fa-f]{6}$/)
    .default("#5865F2"),
  storeImageUrl: z.string().url().max(2000).nullable().default(null),

  /**
   * Como a loja recebe: "pix_manual" (chave PIX da loja e a equipe confere no banco) ou
   * "mercado_pago" (cobrança própria de cada pedido, confirmada sozinha pela API).
   */
  paymentMode: z.enum(["pix_manual", "mercado_pago"]).default("pix_manual"),

  /** PIX manual configurado pelo dono da loja em /config pagamentos (vale mais que o .env). */
  pixKey: z.string().min(1).max(77).nullable().default(null),
  pixKeyType: z.enum(["cpf", "cnpj", "email", "phone", "random"]).nullable().default(null),
  pixMerchantName: z.string().min(1).max(25).nullable().default(null),
  pixMerchantCity: z.string().min(1).max(15).nullable().default(null),

  /**
   * Licenças desta loja, escritas pela central do Kernyx (uso interno). Por produto: data ISO de
   * vencimento, null = sem prazo, ausente = sem licença. updatedAt ausente = a central nunca escreveu.
   * suspended: a equipe do Kernyx suspendeu a loja (uso indevido), com o motivo e desde quando.
   */
  licenses: z
    .object({
      kex: z.string().nullable().optional(),
      nyx: z.string().nullable().optional(),
      suspended: z.object({ reason: z.string().max(500), at: z.string() }).optional(),
      updatedAt: z.string().optional(),
    })
    .default({}),

  /** Central do Kernyx: cargos dos planos que valem como licença de cada bot (ex.: Cliente Kex). */
  licenseRoleIds: z
    .object({
      kex: z.array(z.string().regex(/^\d{17,20}$/)).max(10).default([]),
      nyx: z.array(z.string().regex(/^\d{17,20}$/)).max(10).default([]),
    })
    .default({ kex: [], nyx: [] }),

  /** Cor com que os ícones próprios de cada bot (ID do aplicativo) foram enviados ao Discord (uso interno). */
  brandIconsColor: z.record(z.string(), z.string()).default({}),
});

export type Settings = z.infer<typeof settingsSchema>;
export type SettingKey = keyof Settings;

export const SETTING_KEYS = Object.keys(settingsSchema.shape) as SettingKey[];

export function isSettingKey(key: string): key is SettingKey {
  return (SETTING_KEYS as string[]).includes(key);
}
