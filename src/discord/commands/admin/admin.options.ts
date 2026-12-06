// Funções auxiliares compartilhadas pelos subcomandos de /admin.
import type { AutocompleteInteraction, ChatInputCommandInteraction } from "discord.js";
import { ValidationError } from "../../../lib/errors.js";
import { searchCategories } from "../../../modules/categories/category.service.js";
import { couponSummary, searchCoupons } from "../../../modules/coupons/coupon.service.js";
import { searchProducts } from "../../../modules/products/product.service.js";
import { formatBRL, parseBRL } from "../../../utils/money.js";
import { truncate } from "../../../utils/text.js";
import { isAdmin } from "../../permissions.js";

/** Lê um preço digitado ("19,90", "19.90", "R$ 19,90"). */
export function readPrice(i: ChatInputCommandInteraction, name: string): number | null {
  const raw = i.options.getString(name);
  if (raw === null) return null;
  const cents = parseBRL(raw);
  if (cents === null) throw new ValidationError("Preço inválido. Exemplos válidos: 19,90 · 19.90 · R$ 1.234,56");
  return cents;
}

/** "-" significa "apagar este campo". */
export function readClearable(i: ChatInputCommandInteraction, name: string): string | null | undefined {
  const raw = i.options.getString(name);
  if (raw === null) return undefined;
  return raw.trim() === "-" ? null : raw;
}

/** Sugestões automáticas de categorias e produtos (somente para administradores). */
export async function adminAutocomplete(i: AutocompleteInteraction): Promise<void> {
  if (!(await isAdmin(i))) {
    await i.respond([]);
    return;
  }
  const focused = i.options.getFocused(true);
  const query = String(focused.value).slice(0, 100);

  if (focused.name === "categoria") {
    const categories = await searchCategories(query);
    await i.respond(
      categories.map((c) => ({ name: truncate(`${c.active ? "🟢" : "⚪"} ${c.name}`, 100), value: c.id })),
    );
    return;
  }
  if (focused.name === "produto") {
    const products = await searchProducts(query, { shopOnly: false });
    await i.respond(
      products.map((p) => ({
        name: truncate(`${p.active ? "🟢" : "⚪"} ${p.name} — ${formatBRL(p.priceCents)}`, 100),
        value: p.id,
      })),
    );
    return;
  }
  if (focused.name === "cupom") {
    const coupons = await searchCoupons(query);
    await i.respond(
      coupons.map((c) => ({ name: truncate(`${c.active ? "🟢" : "⚪"} ${c.code} — ${couponSummary(c)}`, 100), value: c.id })),
    );
    return;
  }
  await i.respond([]);
}
