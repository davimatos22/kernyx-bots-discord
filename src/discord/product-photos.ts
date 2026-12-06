// Fotos de produto enviadas pelo próprio Discord (botão 🖼️ Foto ou opção foto: dos comandos).
// A foto fica guardada numa mensagem do canal de logs. O produto guarda o link dela sem os
// parâmetros de validade, e o Discord renova o link sozinho sempre que mostra a foto.
// Por isso a mensagem não pode ser apagada (o texto dela avisa).
import { AttachmentBuilder, MessageFlags, type Client } from "discord.js";
import { BusinessRuleError, ValidationError } from "../lib/errors.js";
import { discordAttachmentBase } from "../modules/products/product.validation.js";
import { getSettings } from "../modules/settings/settings.service.js";
import { truncate } from "../utils/text.js";
import { getWritableChannel } from "./store-panel.js";
import { brandText } from "./ui/icons.js";

const MAX_PRODUCT_PHOTO_BYTES = 8 * 1024 * 1024;
const PHOTO_EXTENSIONS: Record<string, string> = { "image/png": "png", "image/jpeg": "jpg", "image/gif": "gif", "image/webp": "webp" };

interface UploadedPhoto {
  name: string;
  contentType: string | null;
  size: number;
  url: string;
}

function photoExtension(contentType: string | null, size: number): string {
  const type = (contentType ?? "").split(";")[0]!.trim().toLowerCase();
  const extension = PHOTO_EXTENSIONS[type];
  if (!extension) throw new ValidationError("A foto precisa ser uma imagem PNG, JPG, GIF ou WEBP.");
  if (size > MAX_PRODUCT_PHOTO_BYTES) throw new ValidationError("A foto pode ter no máximo 8 MB.");
  return extension;
}

/** Guarda a foto enviada e devolve o link permanente para o produto. */
export async function storeProductPhoto(client: Client, productName: string, upload: UploadedPhoto): Promise<string> {
  photoExtension(upload.contentType, upload.size);
  const response = await fetch(upload.url);
  if (!response.ok) throw new BusinessRuleError("Não consegui baixar a foto do Discord. Tente enviar de novo.");
  return storeProductPhotoData(client, productName, { contentType: upload.contentType, data: Buffer.from(await response.arrayBuffer()) });
}

/** Guarda a foto (já baixada, ex.: enviada pelo painel web) e devolve o link permanente para o produto. */
export async function storeProductPhotoData(client: Client, productName: string, photo: { contentType: string | null; data: Buffer }): Promise<string> {
  const extension = photoExtension(photo.contentType, photo.data.length);
  const { logChannelId } = await getSettings();
  if (!logChannelId) {
    throw new BusinessRuleError("Configure o canal de logs antes (/config instalar ou /config canais): é lá que a foto fica guardada.");
  }
  const channel = await getWritableChannel(client, logChannelId);
  const data = photo.data;

  const message = await channel.send({
    content: brandText(`🖼️ Foto do produto **${truncate(productName, 80)}**.\n-# Não apague esta mensagem: a loja usa ela para mostrar a foto.`),
    files: [new AttachmentBuilder(data, { name: `foto-do-produto.${extension}` })],
    flags: MessageFlags.SuppressNotifications,
    allowedMentions: { parse: [] },
  });
  const url = message.attachments.first()?.url;
  if (!url) throw new BusinessRuleError("O Discord não guardou a foto. Tente de novo.");
  return discordAttachmentBase(url) ?? url;
}
