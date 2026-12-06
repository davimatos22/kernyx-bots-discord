// Identidade visual no Discord: envia os ícones próprios e as figurinhas dos
// personagens como emojis do aplicativo (não ocupam espaço de emoji do servidor)
// e gera os banners.
import { createHash } from "node:crypto";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { AttachmentBuilder, type ApplicationEmoji, type Client, type ClientApplication, type Collection } from "discord.js";
import { hasModule } from "../config/env.js";
import { logger } from "../lib/logger.js";
import { ICON_NAMES, type IconName } from "../modules/branding/icon-paths.js";
import { iconUsesAccent, renderBannerPng, renderIconPng, type BannerInput } from "../modules/branding/render.js";
import type { Settings } from "../modules/settings/settings.definitions.js";
import { getSettings, updateSettings } from "../modules/settings/settings.service.js";
import { setCharacterImages } from "./ui/characters.js";
import { setLoadedIcons } from "./ui/icons.js";

const PREFIX = "kx_";
let running: Promise<boolean> | null = null;

/**
 * Confere os ícones no Discord: envia os que faltam e redesenha os que
 * usam a cor da loja quando ela muda. Retorna true se algo foi enviado.
 */
export function syncBrandIcons(client: Client): Promise<boolean> {
  running ??= syncLoop(client).finally(() => {
    running = null;
  });
  return running;
}

async function syncLoop(client: Client): Promise<boolean> {
  let changed = false;
  // Repete se a cor da loja mudar no meio do envio.
  for (let attempt = 0; attempt < 3; attempt++) {
    const accent = (await getSettings()).storeColor.toUpperCase();
    changed = (await syncOnce(client, accent)) || changed;
    if ((await getSettings()).storeColor.toUpperCase() === accent) break;
  }
  return changed;
}

async function syncOnce(client: Client, accent: string): Promise<boolean> {
  const app = client.application;
  if (!app) return false;
  const { brandIconsColor } = await getSettings();
  // Cada bot (Kex, Nyx) tem os próprios emojis: a cor é guardada por aplicativo.
  const recolor = brandIconsColor[app.id] !== accent;
  const markup: [IconName, string][] = [];
  let changed = false;

  try {
    const existing = await app.emojis.fetch();
    const byName = new Map(existing.filter((e) => e.name?.startsWith(PREFIX)).map((e) => [e.name!.slice(PREFIX.length), e]));

    for (const name of ICON_NAMES) {
      let emoji = byName.get(name);
      if (emoji && recolor && iconUsesAccent(name)) {
        await emoji.delete();
        emoji = undefined;
      }
      if (!emoji) {
        emoji = await app.emojis.create({ attachment: renderIconPng(name, accent), name: PREFIX + name });
        changed = true;
      }
      markup.push([name, emoji.toString()]);
    }
    changed = (await syncCharacters(app, existing)) || changed;
    if (recolor) {
      const latest = (await getSettings()).brandIconsColor;
      await updateSettings({ brandIconsColor: { ...latest, [app.id]: accent } }, "system");
    }
    if (changed) logger.info(`🎨 Ícones do bot atualizados no Discord (cor ${accent}).`);
  } catch (err) {
    logger.warn({ err }, "Não foi possível enviar os ícones do bot; usando emojis comuns por enquanto.");
  } finally {
    // Mesmo com falha no meio, usa os ícones que deram certo.
    setLoadedIcons(markup);
  }
  return changed;
}

const CHARACTERS_DIR = resolve(dirname(fileURLToPath(import.meta.url)), "../../assets/characters");

/**
 * Figurinhas do Kex e da Nyx (assets/characters/<personagem>-<expressão>.png).
 * O nome do emoji leva um pedaço do conteúdo da imagem: trocou a imagem, sobe uma nova.
 * As versões antigas ficam no Discord para as mensagens já enviadas não perderem a imagem.
 */
async function syncCharacters(app: ClientApplication, existing: Collection<string, ApplicationEmoji>): Promise<boolean> {
  if (!existsSync(CHARACTERS_DIR)) return false;
  const entries: [string, string][] = [];
  let changed = false;
  for (const file of readdirSync(CHARACTERS_DIR).filter((f) => /^(kex|nyx)-[a-z]+\.png$/.test(f))) {
    const key = file.slice(0, -".png".length);
    const data = readFileSync(join(CHARACTERS_DIR, file));
    const hash = createHash("sha1").update(data).digest("hex").slice(0, 6);
    const name = `${PREFIX}c_${key.replace("-", "_")}_${hash}`;
    let emoji = existing.find((e) => e.name === name);
    if (!emoji) {
      emoji = await app.emojis.create({ attachment: data, name });
      changed = true;
    }
    entries.push([key, `https://cdn.discordapp.com/emojis/${emoji.id}.png?size=160`]);
  }
  setCharacterImages(entries);
  return changed;
}

/** Atualiza as mensagens fixas (painel da loja, verificação e anúncios) com o visual atual. */
export async function refreshBrandedMessages(client: Client): Promise<void> {
  // Importados aqui para evitar dependência circular com as telas.
  const [{ refreshStorePanel }, { refreshProductPosts }, { refreshVerifyPanel }] = await Promise.all([
    import("./store-panel.js"),
    import("./product-posts.js"),
    import("./security.js"),
  ]);
  // Cada bot só mexe nas mensagens que ele mesmo publicou.
  if (hasModule("loja")) {
    await refreshStorePanel(client);
    await refreshProductPosts(client).catch((err: unknown) => logger.warn({ err }, "Falha ao atualizar os anúncios."));
  }
  if (hasModule("seguranca")) await refreshVerifyPanel(client);
}

// ---------------------------------------------------------------------
// Banners
// ---------------------------------------------------------------------

export const BANNER_FILE = "banner.png";
const bannerCache = new Map<string, Buffer>();

/** Banner pronto para anexar (gerado uma vez para cada texto e cor). */
export function bannerAttachment(input: BannerInput): AttachmentBuilder {
  const key = JSON.stringify(input);
  let png = bannerCache.get(key);
  if (!png) {
    png = renderBannerPng(input);
    if (bannerCache.size >= 50) bannerCache.clear();
    bannerCache.set(key, png);
  }
  return new AttachmentBuilder(png, { name: BANNER_FILE });
}

export function storeBanner(settings: Settings): AttachmentBuilder {
  return bannerAttachment({
    label: "Loja oficial",
    title: settings.storeTitle,
    subtitle: "Pague no PIX e receba na hora, aqui no Discord.",
    footer: settings.ticketCategoryId ? "PIX · Entrega automática · Suporte" : "PIX · Entrega automática",
    accent: settings.storeColor,
  });
}
