// Formulário do painel → dados do comando. Aqui só se converte (texto → número, centavos, sim/não, arquivo
// lido pelo navegador); quem valida é o zod do catálogo de comandos (as mesmas regras do bot). Um valor que
// não dá para converter segue como texto, e o zod responde com a mensagem certa do campo.
import type { CommandType } from "../../modules/dashboard-commands/command-types.js";
import { parseBRL } from "../../utils/money.js";

type Raw = Record<string, unknown>;

const text = (form: URLSearchParams, key: string): string | undefined => form.get(key) ?? undefined;
/** Texto opcional: vazio = null. */
const optional = (form: URLSearchParams, key: string): string | null => {
  const value = form.get(key)?.trim();
  return value ? value : null;
};
/** "19,90" → 1990. */
const money = (form: URLSearchParams, key: string): unknown => {
  const value = form.get(key) ?? "";
  return parseBRL(value) ?? value;
};
/** Número inteiro; vazio = null (campo opcional) ou o texto (o zod recusa). */
const integer = (form: URLSearchParams, key: string): unknown => {
  const value = (form.get(key) ?? "").trim().replace(/\./g, "");
  if (value === "") return null;
  return /^\d{1,9}$/.test(value) ? Number.parseInt(value, 10) : value;
};
const yes = (form: URLSearchParams, key: string): boolean => form.get(key) === "sim";
/** Canal/cargo de uma configuração: ausente = não mexer; "" = remover; ID = trocar. */
const ref = (form: URLSearchParams, key: string): string | null | undefined => {
  if (!form.has(key)) return undefined;
  return form.get(key) || null;
};
/** Arquivo lido pelo navegador ("data:tipo;base64,..."). */
function dataUrl(form: URLSearchParams, key: string): { contentType: string; data: string } | null | string {
  const value = form.get(key) ?? "";
  if (!value) return null;
  const match = /^data:([\w.+/-]{1,100});base64,(.*)$/s.exec(value);
  return match ? { contentType: match[1]!.toLowerCase(), data: match[2]! } : "inválido";
}

const ids = (form: URLSearchParams) => ({
  orderId: text(form, "orderId"),
  ticketId: text(form, "ticketId"),
  reviewId: text(form, "reviewId"),
  productId: text(form, "productId"),
  categoryId: text(form, "categoryId"),
  couponId: text(form, "couponId"),
});

const BUILDERS: Partial<Record<CommandType, (form: URLSearchParams) => Raw>> = {
  "order.refund": (f) => ({ orderId: text(f, "orderId"), reason: text(f, "reason"), restock: yes(f, "restock") }),
  "customer.block": (f) => ({ discordId: text(f, "discordId"), reason: text(f, "reason") }),
  "customer.unblock": (f) => ({ discordId: text(f, "discordId") }),

  "product.create": (f) => ({
    name: text(f, "name") ?? "",
    priceCents: money(f, "price"),
    categoryId: text(f, "categoryId"),
    deliveryType: text(f, "deliveryType"),
    stockMode: text(f, "stockMode"),
  }),
  "product.update": (f) => ({ productId: text(f, "productId"), name: text(f, "name") ?? "", priceCents: money(f, "price"), categoryId: text(f, "categoryId") }),
  "product.active": (f) => ({ productId: text(f, "productId"), active: yes(f, "active") }),
  "product.description": (f) => ({ productId: text(f, "productId"), description: optional(f, "description") }),
  "product.content": (f) => ({ productId: text(f, "productId"), content: text(f, "content") ?? "" }),
  "product.photo": (f) => ({ productId: text(f, "productId"), photo: dataUrl(f, "photo"), url: optional(f, "url") }),
  "product.file": (f) => {
    const file = dataUrl(f, "file");
    return {
      productId: text(f, "productId"),
      file: file && typeof file === "object" ? { name: text(f, "fileName") ?? "", contentType: file.contentType || null, data: file.data } : file ?? "vazio",
    };
  },
  "product.role": (f) => ({ productId: text(f, "productId"), roleId: text(f, "roleId"), days: integer(f, "days") }),
  "product.promo": (f) =>
    yes(f, "end")
      ? { productId: text(f, "productId"), promo: null }
      : { productId: text(f, "productId"), promo: { priceCents: money(f, "price"), hours: integer(f, "hours") } },
  "product.variants": (f) => ({ productId: text(f, "productId"), variantIds: f.getAll("variantIds") }),
  "product.announce": (f) => {
    const mention = text(f, "mention");
    return { productId: text(f, "productId"), channelId: text(f, "channelId"), mention: mention === "everyone" || mention === "here" ? mention : null };
  },

  "stock.count": (f) => ({ productId: text(f, "productId"), count: integer(f, "count") ?? "" }),
  "stock.keys": (f) => ({ productId: text(f, "productId"), keys: (text(f, "keys") ?? "").replace(/^﻿/, "") }),
  "category.create": (f) => ({ name: text(f, "name") ?? "", description: optional(f, "description"), emoji: optional(f, "emoji"), position: integer(f, "position") ?? 0 }),
  "category.update": (f) => ({
    categoryId: text(f, "categoryId"),
    name: text(f, "name") ?? "",
    description: optional(f, "description"),
    emoji: optional(f, "emoji"),
    position: integer(f, "position") ?? 0,
    active: yes(f, "active"),
  }),
  "coupon.create": (f) => {
    const type = text(f, "type");
    return {
      code: text(f, "code") ?? "",
      type,
      // Porcentagem: número inteiro. Valor fixo: em reais (vira centavos).
      value: type === "FIXED" ? money(f, "value") : integer(f, "value"),
      minOrderCents: optional(f, "minOrder") ? money(f, "minOrder") : 0,
      maxUses: integer(f, "maxUses"),
      perUserLimit: integer(f, "perUserLimit"),
      validDays: integer(f, "validDays"),
    };
  },
  "coupon.active": (f) => ({ couponId: text(f, "couponId"), active: yes(f, "active") }),

  "settings.channels": (f) => ({ storeChannelId: ref(f, "storeChannelId"), logChannelId: ref(f, "logChannelId"), reviewsChannelId: ref(f, "reviewsChannelId") }),
  "settings.roles": (f) => ({ adminRoleId: ref(f, "adminRoleId"), supportRoleId: ref(f, "supportRoleId"), customerRoleId: ref(f, "customerRoleId") }),
  "settings.tickets": (f) => ({ ticketCategoryId: ref(f, "ticketCategoryId"), ticketInactivityHours: integer(f, "ticketInactivityHours") ?? "" }),
  "settings.carts": (f) => ({ cartCategoryId: ref(f, "cartCategoryId"), orderCategoryId: ref(f, "orderCategoryId") }),
  "settings.orders": (f) => ({
    orderExpirationMinutes: integer(f, "orderExpirationMinutes") ?? "",
    reminderMinutesBefore: integer(f, "reminderMinutesBefore") ?? "",
    paymentAlertMinutes: integer(f, "paymentAlertMinutes") ?? "",
    paymentTimeoutHours: integer(f, "paymentTimeoutHours") ?? "",
    cartReminderHours: integer(f, "cartReminderHours") ?? "",
  }),
  "settings.messages": (f) => ({
    storeTitle: text(f, "storeTitle") ?? "",
    storeDescription: text(f, "storeDescription") ?? "",
    storeFooter: optional(f, "storeFooter"),
    storeColor: text(f, "storeColor") ?? "",
    storeImageUrl: optional(f, "storeImageUrl"),
  }),
  "payment.pix": (f) => ({ type: text(f, "type") ?? "", key: text(f, "key") ?? "", name: text(f, "name") ?? "", city: text(f, "city") ?? "" }),
  "payment.mode": (f) => ({ mode: text(f, "mode") }),
  "security.settings": (f) => ({
    verifyMinAccountDays: integer(f, "verifyMinAccountDays") ?? undefined,
    verifyRaidLimit: integer(f, "verifyRaidLimit") ?? undefined,
    welcomeChannelId: ref(f, "welcomeChannelId"),
    welcomeGeneralChannelId: ref(f, "welcomeGeneralChannelId"),
    welcomeLeave: f.has("welcomeLeave") ? yes(f, "welcomeLeave") : undefined,
    welcomeMessage: f.has("welcomeMessage") ? optional(f, "welcomeMessage") : undefined,
    serverLogChannelId: ref(f, "serverLogChannelId"),
    antinukeEnabled: f.has("antinukeEnabled") ? yes(f, "antinukeEnabled") : undefined,
    antinukeLimit: integer(f, "antinukeLimit") ?? undefined,
    automodEnabled: f.has("automodEnabled") ? yes(f, "automodEnabled") : undefined,
    automodLinks: text(f, "automodLinks"),
    automodScam: f.has("automodScam") ? yes(f, "automodScam") : undefined,
    automodSpam: f.has("automodSpam") ? yes(f, "automodSpam") : undefined,
    automodMentionLimit: integer(f, "automodMentionLimit") ?? undefined,
    automodTimeoutMinutes: integer(f, "automodTimeoutMinutes") ?? undefined,
    modWarnLimit: integer(f, "modWarnLimit") ?? undefined,
  }),
  "tenant.suspend": (f) => ({ tenantId: text(f, "tenantId"), reason: text(f, "reason") ?? "" }),
  "tenant.reinstate": (f) => ({ tenantId: text(f, "tenantId") }),
  "activation.stage": (f) => ({ orderId: text(f, "orderId"), stage: text(f, "stage") }),
  "activation.note": (f) => ({ orderId: text(f, "orderId"), note: text(f, "note") ?? "" }),
};

/** Dados do comando a partir do formulário (o zod do catálogo valida e descarta o que sobrar). */
export function payloadFromForm(type: CommandType, form: URLSearchParams): Raw {
  const build = BUILDERS[type];
  if (build) return build(form);
  const raw: Raw = {};
  for (const [key, value] of Object.entries({ ...ids(form), discordId: text(form, "discordId") })) if (value !== undefined) raw[key] = value;
  return raw;
}
