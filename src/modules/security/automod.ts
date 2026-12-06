// Moderação automática da Nyx: decide se uma mensagem quebra as regras.
// Só regras puras (sem Discord), para dar para testar: quem age é src/discord/automod.ts.

type LinkRule = "off" | "invites" | "all";

interface AutomodRules {
  links: LinkRule;
  scam: boolean;
  /** Menções (pessoas + cargos) numa mensagem só a partir das quais é spam. 0 = desligado. */
  mentionLimit: number;
}

type Verdict =
  | { kind: "scam"; reason: string }
  | { kind: "invite"; reason: string }
  | { kind: "link"; reason: string }
  | { kind: "mentions"; reason: string };

/** Domínios oficiais que imitações de golpe tentam copiar. */
const OFFICIAL = [
  "discord.com",
  "discord.gg",
  "discordapp.com",
  "discordapp.net",
  "discord.media",
  "discord.new",
  "discord.gift",
  "discordstatus.com",
  "steamcommunity.com",
  "steampowered.com",
  "steamstatic.com",
];

/** Marcas que os golpes imitam (no endereço do site). */
const IMITATED = ["discord", "dlscord", "disc0rd", "discorcl", "dicsord", "discrod", "steam", "stearn", "steancommunity", "nitro"];

const URL_PATTERN = /\b(?:https?:\/\/)?((?:[a-z0-9-]+\.)+[a-z]{2,24})(?:[/?#][^\s<>]*)?/gi;
const INVITE_PATTERN = /\b(?:discord(?:app)?\.com\/invite|discord\.gg|dsc\.gg|discord\.io|discord\.me)\/[\w-]{2,}/i;
/** Termina com algo que parece domínio de verdade (evita "ok.vamos" ser link). */
const KNOWN_TLDS =
  /\.(com|net|org|gg|io|me|br|xyz|ru|tk|ml|ga|cf|gq|top|site|online|link|click|app|dev|shop|store|info|biz|co|us|uk|de|fr|tv|ly|gift|fun|pw|cc|su|icu|live|pro|vip|win|club|cn|in|to)$/i;

/** Endereços (domínios) citados na mensagem. */
export function extractDomains(content: string): string[] {
  const found = new Set<string>();
  for (const match of content.matchAll(URL_PATTERN)) {
    const domain = match[1]!.toLowerCase().replace(/^www\./, "");
    const hasScheme = /^https?:\/\//i.test(match[0]);
    if (hasScheme || KNOWN_TLDS.test(domain)) found.add(domain);
  }
  return [...found];
}

function isOfficial(domain: string): boolean {
  return OFFICIAL.some((official) => domain === official || domain.endsWith(`.${official}`));
}

/** Golpe: site que imita Discord/Steam, ou "nitro grátis" com link. */
export function looksLikeScam(content: string, domains = extractDomains(content)): string | null {
  for (const domain of domains) {
    if (isOfficial(domain)) continue;
    const name = domain.replace(/[^a-z0-9]/g, "");
    if (IMITATED.some((brand) => name.includes(brand))) return `site falso imitando um site oficial (${domain})`;
  }
  const text = content.toLowerCase();
  if (domains.some((d) => !isOfficial(d)) && /nitro/.test(text) && /(free|gr[aá]tis|gift|presente|steam|airdrop)/.test(text)) {
    return "promessa de Nitro grátis com link";
  }
  return null;
}

/** Analisa a mensagem. Exceções (cargo, canal, equipe) ficam por conta de quem chama. */
export function analyzeMessage(content: string, mentions: number, rules: AutomodRules): Verdict | null {
  const domains = extractDomains(content);
  if (rules.scam) {
    const scam = looksLikeScam(content, domains);
    if (scam) return { kind: "scam", reason: scam };
  }
  if (rules.links !== "off" && INVITE_PATTERN.test(content)) return { kind: "invite", reason: "convite de outro servidor" };
  if (rules.links === "all" && domains.some((d) => !d.endsWith("tenor.com") && !d.endsWith("giphy.com"))) {
    return { kind: "link", reason: "link" };
  }
  if (rules.mentionLimit > 0 && mentions >= rules.mentionLimit) {
    return { kind: "mentions", reason: `${mentions} menções numa mensagem` };
  }
  return null;
}

// ---------------------------------------------------------------------
// Flood: muitas mensagens em pouco tempo ou a mesma mensagem repetida
// ---------------------------------------------------------------------

interface FloodRules {
  /** Mensagens dentro da janela que contam como flood. */
  burst: number;
  windowMs: number;
  /** A mesma mensagem repetida este número de vezes (em 30 s) conta como spam. */
  repeats: number;
}

const DEFAULT_FLOOD: FloodRules = { burst: 6, windowMs: 5_000, repeats: 3 };

interface Recent {
  at: number;
  text: string;
}

/** Guarda as últimas mensagens de cada pessoa e diz quando vira flood. */
export class FloodTracker {
  private readonly recent = new Map<string, Recent[]>();

  constructor(private readonly rules: FloodRules = DEFAULT_FLOOD) {}

  /** Registra a mensagem; retorna o motivo se a pessoa passou do limite. */
  hit(userId: string, text: string, now = Date.now()): string | null {
    const keep = Math.max(this.rules.windowMs, 30_000);
    const list = (this.recent.get(userId) ?? []).filter((r) => now - r.at < keep);
    list.push({ at: now, text: text.trim().toLowerCase() });
    this.recent.set(userId, list);

    const inWindow = list.filter((r) => now - r.at < this.rules.windowMs).length;
    if (inWindow >= this.rules.burst) return `${inWindow} mensagens em ${Math.round(this.rules.windowMs / 1000)} segundos`;
    const last = list.at(-1)!.text;
    if (last.length > 0 && list.filter((r) => r.text === last).length >= this.rules.repeats) {
      return "a mesma mensagem repetida várias vezes";
    }
    return null;
  }

  /** Esquece a pessoa (depois da punição, para não punir de novo pela mesma rajada). */
  reset(userId: string): void {
    this.recent.delete(userId);
  }

  /** Limpa quem não manda mensagem há um tempo (chamado de vez em quando). */
  prune(now = Date.now()): void {
    for (const [userId, list] of this.recent) {
      if (list.every((r) => now - r.at > 60_000)) this.recent.delete(userId);
    }
  }
}
