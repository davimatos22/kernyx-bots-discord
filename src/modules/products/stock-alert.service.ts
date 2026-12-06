// "Me avisa quando voltar": quem quer saber quando um produto esgotado volta ao estoque.
import { prisma } from "../../database/client.js";

/** Liga ou desliga o aviso. Retorna true se a pessoa passou a receber. */
export async function toggleStockAlert(discordId: string, productId: string): Promise<boolean> {
  const existing = await prisma.stockAlert.findUnique({ where: { discordId_productId: { discordId, productId } } });
  if (existing) {
    await prisma.stockAlert.delete({ where: { id: existing.id } });
    return false;
  }
  await prisma.stockAlert.create({ data: { discordId, productId } });
  return true;
}

/** Pega (e apaga) quem pediu aviso deste produto. */
export async function takeStockAlerts(productId: string): Promise<string[]> {
  const alerts = await prisma.stockAlert.findMany({ where: { productId }, select: { id: true, discordId: true } });
  if (alerts.length > 0) await prisma.stockAlert.deleteMany({ where: { id: { in: alerts.map((a) => a.id) } } });
  return alerts.map((a) => a.discordId);
}
