// Blocos do visual novo do Discord ("Components V2"): cartões com cor,
// textos, seções com imagem ou botão ao lado, galerias e separadores.
// Limites do Discord por mensagem: 40 componentes e 4000 caracteres de texto.
import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  ContainerBuilder,
  FileBuilder,
  MediaGalleryBuilder,
  MediaGalleryItemBuilder,
  SectionBuilder,
  SeparatorBuilder,
  SeparatorSpacingSize,
  StringSelectMenuBuilder,
  TextDisplayBuilder,
  ThumbnailBuilder,
  parseEmoji,
  type MessageActionRowComponentBuilder,
} from "discord.js";
import { truncate } from "../../utils/text.js";
import { brandEmoji, brandText } from "./icons.js";

type Row = ActionRowBuilder<MessageActionRowComponentBuilder>;
export type Block = TextDisplayBuilder | SeparatorBuilder | SectionBuilder | MediaGalleryBuilder | FileBuilder | Row;
export type TopLevel = ContainerBuilder | Block;

/** Limite de texto de uma mensagem (somando todos os blocos de texto). */
export const MAX_MESSAGE_TEXT = 4000;
/** Limite de componentes de uma mensagem (contando os internos). */
export const MAX_MESSAGE_COMPONENTS = 40;

export function text(content: string): TextDisplayBuilder {
  return new TextDisplayBuilder().setContent(truncate(brandText(content), MAX_MESSAGE_TEXT));
}

/** Linha divisória. */
export function divider(large = false): SeparatorBuilder {
  return new SeparatorBuilder().setDivider(true).setSpacing(large ? SeparatorSpacingSize.Large : SeparatorSpacingSize.Small);
}

/** Texto com um botão ou uma imagem pequena (link https ou attachment://) ao lado. */
export function section(content: string, accessory: ButtonBuilder | { thumbnail: string; description?: string }): SectionBuilder {
  const builder = new SectionBuilder().addTextDisplayComponents(text(content));
  if (accessory instanceof ButtonBuilder) return builder.setButtonAccessory(accessory);
  const thumbnail = new ThumbnailBuilder().setURL(accessory.thumbnail);
  if (accessory.description) thumbnail.setDescription(truncate(accessory.description, 1024));
  return builder.setThumbnailAccessory(thumbnail);
}

/** Galeria de imagens grandes (1 a 10). */
export function gallery(...items: { url: string; description?: string }[]): MediaGalleryBuilder {
  return new MediaGalleryBuilder().addItems(
    items.slice(0, 10).map((item) => {
      const media = new MediaGalleryItemBuilder().setURL(item.url);
      if (item.description) media.setDescription(truncate(item.description, 1024));
      return media;
    }),
  );
}

/** Arquivo anexado à mensagem (precisa ser enviado junto, em `files`). */
export function attachedFile(name: string): FileBuilder {
  return new FileBuilder().setURL(`attachment://${name}`);
}

export function row(...components: MessageActionRowComponentBuilder[]): Row {
  for (const component of components) if (component instanceof StringSelectMenuBuilder) brandSelectOptions(component);
  return new ActionRowBuilder<MessageActionRowComponentBuilder>().addComponents(...components);
}

/** Nos menus, os emojis comuns conhecidos também viram os ícones da marca (como nos botões). */
function brandSelectOptions(menu: StringSelectMenuBuilder): void {
  for (const option of menu.options) {
    const emoji = option.data.emoji;
    if (!emoji?.name || emoji.id) continue;
    const branded = brandEmoji(emoji.name);
    if (branded === emoji.name) continue;
    const parsed = parseEmoji(branded);
    if (parsed?.id) option.setEmoji({ id: parsed.id, name: parsed.name, animated: parsed.animated });
  }
}

export function button(customId: string, label: string, style: ButtonStyle = ButtonStyle.Secondary, emoji?: string): ButtonBuilder {
  const b = new ButtonBuilder().setCustomId(customId).setLabel(label).setStyle(style);
  // No botão azul do Discord (Primary), o ícone na cor da loja pode sumir no fundo: lá vai o emoji comum.
  if (emoji) b.setEmoji(style === ButtonStyle.Primary ? emoji : brandEmoji(emoji));
  return b;
}

export function linkButton(url: string, label: string, emoji?: string): ButtonBuilder {
  const b = new ButtonBuilder().setStyle(ButtonStyle.Link).setURL(url).setLabel(label);
  if (emoji) b.setEmoji(brandEmoji(emoji));
  return b;
}

/**
 * Cartão colorido (contêiner) com os blocos na ordem informada.
 * Valores vazios (null, undefined, false) são ignorados, o que facilita montar telas condicionais.
 */
export type MaybeBlock = Block | null | undefined | false | "";

export function card(color: number | null, blocks: MaybeBlock[]): ContainerBuilder {
  const container = new ContainerBuilder();
  if (color !== null) container.setAccentColor(color);
  for (const block of blocks) {
    if (!block) continue;
    if (block instanceof TextDisplayBuilder) container.addTextDisplayComponents(block);
    else if (block instanceof SeparatorBuilder) container.addSeparatorComponents(block);
    else if (block instanceof SectionBuilder) container.addSectionComponents(block);
    else if (block instanceof MediaGalleryBuilder) container.addMediaGalleryComponents(block);
    else if (block instanceof FileBuilder) container.addFileComponents(block);
    else container.addActionRowComponents(block);
  }
  return container;
}

/** Linhas "**Nome:** valor" para listas de informações. */
export function facts(entries: ([string, string] | null | undefined | false)[]): string {
  return entries
    .filter((entry): entry is [string, string] => Boolean(entry))
    .map(([name, value]) => `**${name}:** ${value}`)
    .join("\n");
}
