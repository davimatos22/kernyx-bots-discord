// Ícones próprios do bot nas mensagens. Enquanto os emojis do aplicativo não
// carregam (ou se o envio falhar), cada ícone usa um emoji comum de reserva.
//
// As telas podem usar `ic("cart")` direto ou escrever o emoji comum (🛒):
// textos e botões trocam os emojis conhecidos pelos ícones da marca.
import { ICONS, type IconName } from "../../modules/branding/icon-paths.js";

export type { IconName };

const loaded = new Map<IconName, string>();

/** Registra os emojis do aplicativo (nome do ícone → "<:kx_nome:id>"). */
export function setLoadedIcons(entries: Iterable<[IconName, string]>): void {
  loaded.clear();
  for (const [name, markup] of entries) loaded.set(name, markup);
}

/** Ícone para textos e botões (`button(..., ic("cart"))`). */
export function ic(name: IconName): string {
  return loaded.get(name) ?? ICONS[name].fallback;
}

/** Emojis comuns que viram ícones da marca. */
const EMOJI_TO_ICON: Record<string, IconName> = {
  "🛍": "shop",
  "🛒": "cart",
  "📋": "orders",
  "🧾": "orders",
  "💬": "support",
  "🔎": "search",
  "🔍": "search",
  "🏠": "home",
  "⬅": "back",
  "◀": "prev",
  "▶": "next",
  "⚡": "buy",
  "💠": "pix",
  "🏷": "price",
  "📦": "stock",
  "🚚": "delivery",
  "⭐": "star",
  "✅": "check",
  "✔": "check",
  "❌": "cross",
  "✖": "cross",
  "⚠": "warn",
  "⏳": "clock",
  "⌛": "clock",
  "⏰": "clock",
  "🕒": "clock",
  "🔒": "lock",
  "🔐": "lock",
  "🔓": "unlock",
  "🛡": "shield",
  "🔑": "key",
  "📎": "file",
  "📁": "file",
  "📄": "file",
  "📝": "edit",
  "🎟": "coupon",
  "🎫": "ticket",
  "👤": "user",
  "👥": "user",
  "🎁": "gift",
  "🔄": "refresh",
  "♻": "refresh",
  "⚙": "settings",
  "📊": "chart",
  "📈": "chart",
  "🔔": "bell",
  "🗑": "trash",
  "✏": "edit",
  "➕": "plus",
  "➖": "minus",
  "🔢": "plus",
  "🔳": "qr",
  "💰": "money",
  "💵": "money",
  "💳": "money",
  "🔥": "fire",
  "📣": "megaphone",
  "📢": "megaphone",
  "🔗": "link",
  "🚫": "ban",
  "⛔": "ban",
  "↩": "undo",
  "📨": "send",
  "📩": "send",
  "👁": "eye",
  "✨": "sparkle",
  "🤝": "hand",
  "ℹ": "info",
  // Emojis das telas mais novas (ativação, denúncia, ficha da loja, moderação).
  "🚀": "rocket",
  "🖼": "image",
  "🔇": "mute",
  "👢": "kick",
  "☁": "cloud",
  "📅": "calendar",
  "🎉": "sparkle",
  "🚨": "warn",
  "❗": "warn",
  "❓": "info",
  "🛠": "settings",
  "🧰": "settings",
  "📬": "send",
  "🕓": "clock",
  "🕘": "clock",
  "⏱": "clock",
  "👉": "next",
  "🏪": "shop",
  "✋": "hand",
  "👋": "hand",
  "🙈": "eye",
  "💾": "file",
  "🔨": "ban",
  "🕊": "unlock",
  "🧹": "trash",
  // As bolinhas de situação (🟢 ⚪ 🔴 🟡) ficam como emojis comuns: aparecem dezenas de vezes nas
  // listas, e cada ícone da marca ocupa ~32 caracteres do limite de 4000 da mensagem.
};

const EMOJI_PATTERN = new RegExp(`(${Object.keys(EMOJI_TO_ICON).join("|")})\\uFE0F?`, "gu");
/** Trechos de código (``` ``` e ` `) ficam como estão: lá dentro o ícone apareceria como texto. */
const CODE_PATTERN = /(```[\s\S]*?```|`[^`\n]*`)/g;

/** Troca os emojis comuns conhecidos pelos ícones da marca (fora de trechos de código). */
export function brandText(content: string): string {
  if (loaded.size === 0) return content;
  return content
    .split(CODE_PATTERN)
    .map((part, index) => (index % 2 === 1 ? part : part.replace(EMOJI_PATTERN, (_, emoji: string) => ic(EMOJI_TO_ICON[emoji]!))))
    .join("");
}

/** Emoji de um botão: o ícone da marca equivalente, se houver. */
export function brandEmoji(emoji: string): string {
  if (loaded.size === 0) return emoji;
  const icon = EMOJI_TO_ICON[emoji.replace(/\uFE0F/g, "")];
  return icon ? ic(icon) : emoji;
}
