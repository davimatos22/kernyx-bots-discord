// Preço que vale agora: o normal ou o da promoção relâmpago (se ainda não acabou).
export interface Priced {
  priceCents: number;
  promoPriceCents: number | null;
  promoEndsAt: Date | null;
}

export function promoActive(product: Priced, now = new Date()): boolean {
  return (
    product.promoPriceCents != null &&
    product.promoEndsAt != null &&
    product.promoEndsAt.getTime() > now.getTime() &&
    product.promoPriceCents < product.priceCents
  );
}

export function currentPriceCents(product: Priced, now = new Date()): number {
  return promoActive(product, now) ? product.promoPriceCents! : product.priceCents;
}

/** Desconto da promoção em porcentagem (arredondado), para mostrar "-30%". */
export function promoPercent(product: Priced): number {
  if (product.promoPriceCents === null || product.priceCents <= 0) return 0;
  return Math.round((1 - product.promoPriceCents / product.priceCents) * 100);
}
