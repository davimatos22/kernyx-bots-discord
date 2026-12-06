// Gera as imagens da marca da loja: ícones (emojis do bot) e o banner dos painéis.
// Tudo é desenhado em SVG e convertido para PNG, com as fontes que ficam em assets/fonts.
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { Resvg } from "@resvg/resvg-js";
import { ICONS, type IconName } from "./icon-paths.js";

const FONTS_DIR = resolve(dirname(fileURLToPath(import.meta.url)), "../../../assets/fonts");
const FONT_FILES = existsSync(FONTS_DIR)
  ? readdirSync(FONTS_DIR)
      .filter((f) => f.endsWith(".ttf"))
      .map((f) => join(FONTS_DIR, f))
  : [];

function toPng(svg: string): Buffer {
  const resvg = new Resvg(svg, { font: { fontFiles: FONT_FILES, loadSystemFonts: false, defaultFontFamily: "Inter" } });
  return resvg.render().asPng();
}

function escapeXml(value: string): string {
  return value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

/** Remove emojis e símbolos que as fontes da marca não têm. */
function plainText(value: string): string {
  return value
    .replace(/<a?:\w+:\d+>/g, "")
    .replace(/[^\p{L}\p{N}\s.,:;!?&@#%$()'"+\-–—/·]/gu, "")
    .replace(/\s+/g, " ")
    .trim();
}

/** true quando o ícone é desenhado na cor da loja (muda junto com ela). */
export function iconUsesAccent(name: IconName): boolean {
  return !("color" in ICONS[name]);
}

/** Ícone 128x128 na cor de destaque da loja (ou na cor fixa do ícone). */
export function renderIconPng(name: IconName, accent: string): Buffer {
  const icon = ICONS[name];
  const filled = "fill" in icon && icon.fill;
  const color = "color" in icon ? icon.color : accent;
  const svg =
    '<svg xmlns="http://www.w3.org/2000/svg" width="128" height="128" viewBox="0 0 128 128">' +
    `<g transform="translate(8 8) scale(4.6667)" fill="${filled ? color : "none"}" stroke="${color}" ` +
    'stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round">' +
    icon.svg +
    "</g></svg>";
  return toPng(svg);
}

export interface BannerInput {
  /** Texto pequeno acima do título (ex.: "LOJA OFICIAL"). */
  label: string;
  title: string;
  subtitle?: string | null;
  /** Linha discreta no rodapé do banner. */
  footer?: string | null;
  accent: string;
}

/** Banner 1200x400 para o topo dos painéis. */
export function renderBannerPng(input: BannerInput): Buffer {
  const accent = input.accent;
  const title = plainText(input.title) || "Loja";
  const subtitle = input.subtitle ? plainText(input.subtitle) : "";
  // Títulos longos diminuem para caber na metade esquerda.
  const titleSize = Math.round(Math.max(44, Math.min(84, 760 / (title.length * 0.62))));
  const initial = title.charAt(0).toUpperCase();

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="400" viewBox="0 0 1200 400">
  <defs>
    <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="#0b0b10"/><stop offset="1" stop-color="#14141c"/>
    </linearGradient>
    <radialGradient id="glow" cx="0.86" cy="0.12" r="0.8">
      <stop offset="0" stop-color="${accent}" stop-opacity="0.5"/>
      <stop offset="0.4" stop-color="${accent}" stop-opacity="0.12"/>
      <stop offset="1" stop-color="${accent}" stop-opacity="0"/>
    </radialGradient>
    <linearGradient id="rule" x1="0" y1="0" x2="1" y2="0">
      <stop offset="0" stop-color="${accent}"/><stop offset="1" stop-color="${accent}" stop-opacity="0"/>
    </linearGradient>
    <linearGradient id="mono" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="${accent}" stop-opacity="0.35"/><stop offset="1" stop-color="${accent}" stop-opacity="0.02"/>
    </linearGradient>
  </defs>
  <rect width="1200" height="400" fill="url(#bg)"/>
  <rect width="1200" height="400" fill="url(#glow)"/>
  <text x="1150" y="455" text-anchor="end" font-family="Sora" font-weight="700" font-size="540" fill="none" stroke="url(#mono)" stroke-width="2.5">${escapeXml(initial)}</text>
  <text x="74" y="${subtitle ? 132 : 158}" font-family="Inter" font-weight="600" font-size="19" letter-spacing="6" fill="${accent}">${escapeXml(plainText(input.label).toUpperCase())}</text>
  <text x="70" y="${subtitle ? 132 + titleSize + 8 : 158 + titleSize + 10}" font-family="Sora" font-weight="700" font-size="${titleSize}" letter-spacing="-1" fill="#f4f4f6">${escapeXml(title)}</text>
  ${subtitle ? `<text x="74" y="${132 + titleSize + 60}" font-family="Inter" font-weight="500" font-size="26" fill="#a3a3ae">${escapeXml(subtitle)}</text>` : ""}
  <rect x="74" y="318" width="240" height="2" fill="url(#rule)"/>
  ${input.footer ? `<text x="74" y="352" font-family="Inter" font-weight="600" font-size="15" letter-spacing="3.5" fill="#6f6f7c">${escapeXml(plainText(input.footer).toUpperCase())}</text>` : ""}
  <rect y="398" width="1200" height="2" fill="${accent}" opacity="0.55"/>
</svg>`;
  return toPng(svg);
}

const CHARACTERS_DIR = resolve(dirname(fileURLToPath(import.meta.url)), "../../../assets/characters");

interface WelcomeInput {
  /** Foto de perfil da pessoa (PNG). Sem ela, aparece a inicial do nome. */
  avatarPng: Buffer | null;
  name: string;
  /** Linha de baixo (ex.: "Membro nº 128 · Kernyx System"). */
  subtitle: string;
  accent: string;
}

/** Imagem de boas-vindas 1200x400: foto redonda, nome e a Nyx brilhando à direita. */
export function renderWelcomePng(input: WelcomeInput): Buffer {
  const name = plainText(input.name) || "visitante";
  const nameSize = Math.round(Math.max(40, Math.min(76, 640 / (name.length * 0.6))));
  const nyxFile = join(CHARACTERS_DIR, "nyx-neutra.png");
  const nyx = existsSync(nyxFile) ? `data:image/png;base64,${readFileSync(nyxFile).toString("base64")}` : null;
  const avatar = input.avatarPng
    ? `<image href="data:image/png;base64,${input.avatarPng.toString("base64")}" x="70" y="80" width="240" height="240" clip-path="url(#round)"/>`
    : `<circle cx="190" cy="200" r="120" fill="#16213f"/><text x="190" y="236" text-anchor="middle" font-family="Sora" font-weight="700" font-size="110" fill="#eaf0ff">${escapeXml(name.charAt(0).toUpperCase())}</text>`;

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="400" viewBox="0 0 1200 400">
  <defs>
    <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#070c1b"/><stop offset="1" stop-color="#101a36"/></linearGradient>
    <radialGradient id="glow" cx="0.88" cy="0.45" r="0.5">
      <stop offset="0" stop-color="#22D3EE" stop-opacity="0.28"/><stop offset="1" stop-color="#22D3EE" stop-opacity="0"/>
    </radialGradient>
    <linearGradient id="ring" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${input.accent}"/><stop offset="1" stop-color="#22D3EE"/></linearGradient>
    <clipPath id="round"><circle cx="190" cy="200" r="120"/></clipPath>
  </defs>
  <rect width="1200" height="400" fill="url(#bg)"/>
  <rect width="1200" height="400" fill="url(#glow)"/>
  <circle cx="190" cy="200" r="131" fill="none" stroke="url(#ring)" stroke-width="8"/>
  ${avatar}
  <text x="370" y="150" font-family="Inter" font-weight="600" font-size="22" letter-spacing="6" fill="#22D3EE">BEM-VINDO(A)</text>
  <text x="366" y="${150 + nameSize + 14}" font-family="Sora" font-weight="700" font-size="${nameSize}" letter-spacing="-1" fill="#f4f6fb">${escapeXml(name)}</text>
  <text x="370" y="${150 + nameSize + 70}" font-family="Inter" font-weight="500" font-size="28" fill="#a6b3d3">${escapeXml(plainText(input.subtitle))}</text>
  ${nyx ? `<image href="${nyx}" x="930" y="60" width="270" height="270" style="mix-blend-mode:screen"/>` : ""}
  <rect y="396" width="1200" height="4" fill="url(#ring)"/>
</svg>`;
  return toPng(svg);
}

export interface SalesPanelInput {
  /** Linha pequena do topo (ex.: "VENDAS · ÚLTIMOS 7 DIAS"). */
  label: string;
  /** Faturamento já formatado (ex.: "R$ 1.284,50"). */
  revenue: string;
  /** Comparação com o período anterior (null quando não dá para comparar). */
  change: { text: string; trend: "up" | "down" | "flat" } | null;
  /** Linha de baixo (pedidos, ticket médio, conversão). */
  details: string;
  /** Barras do gráfico, da mais antiga para a mais nova. `value` formatado aparece em cima da barra. */
  bars: { label: string; cents: number; value: string }[];
  accent: string;
}

const TREND_COLORS = { up: "#3ECF8E", down: "#F0525A", flat: "#8b8b97" } as const;

/** Painel de vendas 1200x560: faturamento em destaque, comparação e gráfico de barras por dia. */
export function renderSalesPanelPng(input: SalesPanelInput): Buffer {
  const accent = input.accent;
  const left = 64;
  const right = 1136;
  const baseline = 488;
  const chartHeight = 170;
  const n = Math.max(1, input.bars.length);
  const gap = n <= 7 ? 22 : 6;
  const barWidth = (right - left - gap * (n - 1)) / n;
  const max = Math.max(0, ...input.bars.map((b) => b.cents));
  const best = max > 0 ? input.bars.findIndex((b) => b.cents === max) : -1;
  // Com muitos dias, só alguns rótulos cabem embaixo.
  const labelEvery = n <= 7 ? 1 : n <= 14 ? 2 : 5;

  const bars = input.bars
    .map((bar, i) => {
      const x = left + i * (barWidth + gap);
      const center = x + barWidth / 2;
      const height = max > 0 ? Math.max(bar.cents > 0 ? 6 : 3, (bar.cents / max) * chartHeight) : 3;
      const fill = bar.cents === 0 ? "#2a2a36" : i === best ? accent : accent;
      const opacity = bar.cents === 0 ? 1 : i === best ? 1 : 0.55;
      const showValue = bar.cents > 0 && (n <= 7 || i === best);
      const showLabel = n <= 7 || i % labelEvery === 0 || i === n - 1;
      return (
        `<rect x="${x.toFixed(1)}" y="${(baseline - height).toFixed(1)}" width="${barWidth.toFixed(1)}" height="${height.toFixed(1)}" rx="${Math.min(8, barWidth / 3).toFixed(1)}" fill="${fill}" opacity="${opacity}"/>` +
        (showValue
          ? `<text x="${center.toFixed(1)}" y="${(baseline - height - 12).toFixed(1)}" text-anchor="middle" font-family="Inter" font-weight="600" font-size="${n <= 7 ? 19 : 17}" fill="${i === best ? "#f4f4f6" : "#a3a3ae"}">${escapeXml(bar.value)}</text>`
          : "") +
        (showLabel
          ? `<text x="${center.toFixed(1)}" y="${baseline + 34}" text-anchor="middle" font-family="Inter" font-weight="500" font-size="18" fill="#6f6f7c">${escapeXml(bar.label)}</text>`
          : "")
      );
    })
    .join("");

  const change = input.change
    ? `<text x="${left + 4}" y="214" font-family="Inter" font-weight="600" font-size="24" fill="${TREND_COLORS[input.change.trend]}">${escapeXml(
        `${input.change.trend === "up" ? "▲ " : input.change.trend === "down" ? "▼ " : ""}${input.change.text}`,
      )}</text>`
    : "";
  const empty =
    max === 0
      ? `<text x="600" y="${baseline - 70}" text-anchor="middle" font-family="Inter" font-weight="500" font-size="24" fill="#6f6f7c">Nenhuma venda nesses dias</text>`
      : "";

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="560" viewBox="0 0 1200 560">
  <defs>
    <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#0b0b10"/><stop offset="1" stop-color="#14141c"/></linearGradient>
    <radialGradient id="glow" cx="0.9" cy="0.05" r="0.75">
      <stop offset="0" stop-color="${accent}" stop-opacity="0.38"/><stop offset="0.45" stop-color="${accent}" stop-opacity="0.08"/><stop offset="1" stop-color="${accent}" stop-opacity="0"/>
    </radialGradient>
  </defs>
  <rect width="1200" height="560" fill="url(#bg)"/>
  <rect width="1200" height="560" fill="url(#glow)"/>
  <text x="${left + 4}" y="74" font-family="Inter" font-weight="600" font-size="18" letter-spacing="5" fill="${accent}">${escapeXml(plainText(input.label).toUpperCase())}</text>
  <text x="${left}" y="160" font-family="Sora" font-weight="700" font-size="78" letter-spacing="-2" fill="#f4f4f6">${escapeXml(input.revenue)}</text>
  ${change}
  <text x="${left + 4}" y="${input.change ? 254 : 214}" font-family="Inter" font-weight="500" font-size="22" fill="#a3a3ae">${escapeXml(plainText(input.details))}</text>
  <line x1="${left}" y1="${baseline + 0.5}" x2="${right}" y2="${baseline + 0.5}" stroke="#2a2a36" stroke-width="1"/>
  ${bars}
  ${empty}
  <rect y="557" width="1200" height="3" fill="${accent}" opacity="0.55"/>
</svg>`;
  return toPng(svg);
}
