// Personagens nas mensagens: o Kex (loja) e a Nyx (segurança) aparecem ao lado
// dos avisos, com a expressão do momento (comemorando, pensando...).
// As imagens ficam em assets/characters e são enviadas ao Discord como emojis do
// aplicativo; o link do emoji vira a imagem pequena ao lado do texto.
import { section, text, type Block } from "./v2.js";

export type Character = "kex" | "nyx";
export type Mood = "joinha" | "piscando" | "pensando" | "surpreso" | "comemorando" | "dormindo" | "neutra";

const NAMES: Record<Character, string> = { kex: "Kex", nyx: "Nyx" };

/** "kex-comemorando" → link da imagem. */
const images = new Map<string, string>();

export function setCharacterImages(entries: Iterable<[string, string]>): void {
  images.clear();
  for (const [key, url] of entries) images.set(key, url);
}

/** Link da imagem do personagem. Sem a expressão pedida, usa outra dele; sem nenhuma, null. */
function characterImage(who: Character, mood: Mood): string | null {
  const exact = images.get(`${who}-${mood}`);
  if (exact) return exact;
  for (const [key, url] of images) if (key.startsWith(`${who}-`)) return url;
  return null;
}

/** Texto com o personagem ao lado (ou só o texto, enquanto as imagens não carregaram). */
export function withCharacter(content: string, who: Character, mood: Mood): Block {
  const url = characterImage(who, mood);
  return url ? section(content, { thumbnail: url, description: NAMES[who] }) : text(content);
}
