// Lembrete de carrinho esquecido: quem deixou itens no carrinho e sumiu recebe
// uma mensagem (uma vez; de novo só se mexer no carrinho depois).
import { prisma } from "../../database/client.js";
import { currentPriceCents } from "../products/pricing.js";

interface AbandonedCart {
  discordId: string;
  items: { name: string; quantity: number }[];
  totalCents: number;
}

export async function takeAbandonedCarts(hours: number, now = new Date()): Promise<AbandonedCart[]> {
  if (hours <= 0) return [];
  const cutoff = new Date(now.getTime() - hours * 3_600_000);
  const carts = await prisma.cart.findMany({
    where: { items: { some: {} }, user: { blockedAt: null } },
    include: {
      items: { include: { product: { select: { name: true, priceCents: true, promoPriceCents: true, promoEndsAt: true, active: true, archivedAt: true } } } },
      user: { select: { id: true, discordId: true } },
    },
    take: 200,
  });

  const taken: AbandonedCart[] = [];
  for (const cart of carts) {
    // Pelos itens: a data do carrinho muda também quando o lembrete é marcado.
    const lastActivity = Math.max(...cart.items.map((i) => i.updatedAt.getTime()));
    if (lastActivity > cutoff.getTime()) continue;
    if (cart.reminderSentAt && cart.reminderSentAt.getTime() >= lastActivity) continue;
    const items = cart.items.filter((i) => i.product.active && !i.product.archivedAt);
    if (items.length === 0) continue;
    // Quem já tem pedido esperando PIX ou conferência não precisa do lembrete.
    const open = await prisma.order.count({ where: { userId: cart.user.id, status: { in: ["PENDING", "WAITING_PAYMENT"] } } });
    if (open > 0) continue;

    const { count } = await prisma.cart.updateMany({
      where: { id: cart.id, OR: [{ reminderSentAt: null }, { reminderSentAt: { lt: new Date(lastActivity) } }] },
      data: { reminderSentAt: now },
    });
    if (count === 0) continue;
    taken.push({
      discordId: cart.user.discordId,
      items: items.map((i) => ({ name: i.product.name, quantity: i.quantity })),
      totalCents: items.reduce((sum, i) => sum + currentPriceCents(i.product) * i.quantity, 0),
    });
  }
  return taken;
}
