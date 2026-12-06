// Anúncios de produtos em canais: onde cada anúncio foi publicado.
import { prisma } from "../../database/client.js";
import type { ProductPost } from "../../generated/prisma/client.js";

export type PostMention = "everyone" | "here";

export async function saveProductPost(input: {
  productId: string;
  channelId: string;
  messageId: string;
  mention: PostMention | null;
  createdBy: string;
}): Promise<ProductPost> {
  return prisma.productPost.create({ data: input });
}

export async function listProductPosts(productId?: string): Promise<ProductPost[]> {
  return prisma.productPost.findMany({
    where: productId ? { productId } : {},
    orderBy: { createdAt: "asc" },
  });
}

/** Esquece um anúncio cuja mensagem (ou canal) foi apagada. */
export async function forgetProductPost(messageId: string): Promise<void> {
  await prisma.productPost.deleteMany({ where: { messageId } });
}
