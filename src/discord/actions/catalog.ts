// Ações de produto que dependem do Discord (cargo vendável, anúncio, foto guardada no canal de logs),
// usadas pelos botões de administração e pela fila do painel web.
import type { Client } from "discord.js";
import { env } from "../../config/env.js";
import { BusinessRuleError, ValidationError } from "../../lib/errors.js";
import { getProductOrThrow, setProductRole, updateProduct } from "../../modules/products/product.service.js";
import type { PostMention } from "../../modules/products/product-post.service.js";
import { storeProductPhotoData } from "../product-photos.js";
import { publishProductPost } from "../product-posts.js";
import { reservedRoleProblem, sellableRoleProblem } from "../role-grants.js";

/** Cargo que o cliente ganha ao comprar (null = para sempre). Confere se o bot pode dar esse cargo. */
export async function setProductRoleChecked(
  client: Client,
  input: { productId: string; roleId: string; days: number | null },
  actorId: string,
): Promise<string> {
  const guild = await client.guilds.fetch(env.DISCORD_GUILD_ID);
  const role = await guild.roles.fetch(input.roleId).catch(() => null);
  if (!role) throw new ValidationError("Não encontrei esse cargo.");
  const problem = (await reservedRoleProblem(role.id)) ?? sellableRoleProblem(guild, role);
  if (problem) throw new BusinessRuleError(problem);
  await setProductRole(input.productId, { roleId: role.id, days: input.days }, actorId);
  return `Quem comprar ganha ${role.toString()} ${input.days ? `por ${input.days} dia(s)` : "para sempre"}.`;
}

/** Publica o anúncio do produto num canal (só produto ativo). */
export async function announceProduct(
  client: Client,
  input: { productId: string; channelId: string; mention: PostMention | null },
  actorId: string,
): Promise<{ url: string }> {
  const product = await getProductOrThrow(input.productId);
  if (!product.active) throw new BusinessRuleError("Ative o produto antes de anunciar (botão 🟢 Ativar).");
  return publishProductPost(client, { ...input, actorId });
}

/** Foto enviada pelo painel (já lida) ou link de imagem; sem nenhum dos dois, o produto fica sem foto. */
export async function setProductPhotoFromPanel(
  client: Client,
  input: { productId: string; photo: { contentType: string; data: Buffer } | null; url: string | null },
  actorId: string,
): Promise<string> {
  const product = await getProductOrThrow(input.productId);
  const imageUrl = input.photo ? await storeProductPhotoData(client, product.name, input.photo) : input.url;
  await updateProduct(input.productId, { imageUrl }, actorId);
  return imageUrl
    ? `Foto salva.${input.photo ? " Ela fica guardada no canal de logs: não apague aquela mensagem." : ""} Os anúncios se atualizam sozinhos.`
    : "O produto ficou sem foto. Os anúncios mostram um banner com o nome e o preço.";
}
