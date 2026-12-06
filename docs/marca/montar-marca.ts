// Monta as imagens da marca a partir da ficha dos personagens (docs/marca/ficha-kex-nyx.png):
//   kex-avatar.png       foto de perfil do bot (1024x1024)
//   nyx.png              Nyx recortada (ícone do Kernyx Guard)
//   banner-perfil.png    banner do perfil do bot (1200x480, proporção do Discord)
// Uso: npx tsx docs/marca/montar-marca.ts
import { readFileSync, writeFileSync } from "node:fs";
import { Resvg } from "@resvg/resvg-js";

const DIR = "docs/marca";
const FONTS = ["Sora_700Bold.ttf", "Sora_600SemiBold.ttf", "Inter_500Medium.ttf", "Inter_600SemiBold.ttf"].map((f) => `assets/fonts/${f}`);
const ficha = `data:image/png;base64,${readFileSync(`${DIR}/ficha-kex-nyx.png`).toString("base64")}`;
const FICHA_W = 1214;
const FICHA_H = 1295;

function render(svg: string, file: string): void {
  const png = new Resvg(svg, { font: { fontFiles: FONTS, loadSystemFonts: false, defaultFontFamily: "Inter" } }).render().asPng();
  writeFileSync(`${DIR}/${file}`, png);
  console.log(`✔ ${file}`);
}

/** Um pedaço da ficha (x, y, largura, altura) desenhado em (dx, dy) com a escala dada. */
function piece(x: number, y: number, scale: number, dx: number, dy: number, extra = ""): string {
  return `<image href="${ficha}" width="${FICHA_W}" height="${FICHA_H}" transform="translate(${dx - x * scale} ${dy - y * scale}) scale(${scale})" ${extra}/>`;
}

// ---------------------------------------------------------------------
// Foto de perfil: o rosto do Kex (quadro de cima à direita da ficha).
// ---------------------------------------------------------------------
{
  const size = 1024;
  const crop = { x: 548, y: 20, w: 640 };
  const s = size / crop.w;
  render(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}">
      <defs>
        <radialGradient id="glow" cx="0.5" cy="0.42" r="0.6">
          <stop offset="0" stop-color="#22D3EE" stop-opacity="0.16"/><stop offset="1" stop-color="#22D3EE" stop-opacity="0"/>
        </radialGradient>
      </defs>
      <rect width="${size}" height="${size}" fill="#0B1020"/>
      ${piece(crop.x, crop.y, s, 0, 0)}
      <rect width="${size}" height="${size}" fill="url(#glow)" style="mix-blend-mode:screen"/>
    </svg>`,
    "kex-avatar.png",
  );
}

// ---------------------------------------------------------------------
// Nyx sozinha (quadro de baixo à direita), em fundo escuro da marca.
// ---------------------------------------------------------------------
{
  const crop = { x: 740, y: 760, w: 300, h: 480 };
  const s = 2;
  render(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${crop.w * s}" height="${crop.h * s}">
      <rect width="100%" height="100%" fill="#0B1020"/>
      ${piece(crop.x, crop.y, s, 0, 0)}
    </svg>`,
    "nyx.png",
  );
}

// ---------------------------------------------------------------------
// Banner do perfil: nome à esquerda, Nyx no meio e o rosto do Kex à direita.
// O Discord cobre o canto de baixo à esquerda com a foto: o texto fica mais acima.
// ---------------------------------------------------------------------
{
  const W = 1200;
  const H = 480;
  const kexScale = H / 700;
  const kexX = W - 640 * kexScale + 20;
  render(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}">
      <defs>
        <radialGradient id="glowR" cx="0.82" cy="0.35" r="0.6">
          <stop offset="0" stop-color="#3B82F6" stop-opacity="0.35"/><stop offset="1" stop-color="#3B82F6" stop-opacity="0"/>
        </radialGradient>
        <linearGradient id="fadeL" x1="0" y1="0" x2="1" y2="0">
          <stop offset="0" stop-color="#fff" stop-opacity="0"/><stop offset="0.28" stop-color="#fff" stop-opacity="1"/>
        </linearGradient>
        <linearGradient id="fadeB" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0.7" stop-color="#fff" stop-opacity="1"/><stop offset="1" stop-color="#fff" stop-opacity="0"/>
        </linearGradient>
        <mask id="kexMask"><rect x="${kexX}" width="${W - kexX}" height="${H}" fill="url(#fadeL)"/></mask>
        <mask id="kexMaskB"><rect width="${W}" height="${H}" fill="url(#fadeB)"/></mask>
        <radialGradient id="nyxFade" cx="0.5" cy="0.5" r="0.5">
          <stop offset="0.75" stop-color="#fff" stop-opacity="1"/><stop offset="1" stop-color="#fff" stop-opacity="0"/>
        </radialGradient>
        <mask id="nyxMask"><ellipse cx="660" cy="240" rx="115" ry="165" fill="url(#nyxFade)"/></mask>
        <linearGradient id="brand" x1="0" y1="0" x2="1" y2="0">
          <stop offset="0" stop-color="#3B82F6"/><stop offset="1" stop-color="#22D3EE"/>
        </linearGradient>
      </defs>
      <rect width="${W}" height="${H}" fill="#0B1020"/>
      <rect width="${W}" height="${H}" fill="url(#glowR)"/>
      <g mask="url(#kexMaskB)"><g mask="url(#kexMask)">${piece(548, 0, kexScale, kexX, 0)}</g></g>
      <g mask="url(#nyxMask)" style="mix-blend-mode:screen">${piece(750, 740, 0.6, 579, 90)}</g>
      <text x="72" y="210" font-family="Sora" font-weight="700" font-size="104" letter-spacing="-2" fill="#F4F6FB">kernyx</text>
      <rect x="76" y="238" width="180" height="5" rx="2.5" fill="url(#brand)"/>
      <text x="76" y="290" font-family="Inter" font-weight="500" font-size="28" fill="#9FB3D1">Loja e segurança pro seu servidor</text>
    </svg>`,
    "banner-perfil.png",
  );
}

// ---------------------------------------------------------------------
// Foto de perfil da Nyx: ela no centro, com um brilho atrás.
// ---------------------------------------------------------------------
{
  const size = 1024;
  const crop = { x: 645, y: 750, w: 480 };
  const s = size / crop.w;
  render(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}">
      <defs>
        <radialGradient id="glow" cx="0.5" cy="0.5" r="0.55">
          <stop offset="0" stop-color="#3B82F6" stop-opacity="0.22"/><stop offset="1" stop-color="#3B82F6" stop-opacity="0"/>
        </radialGradient>
      </defs>
      <rect width="${size}" height="${size}" fill="#0B1020"/>
      <rect width="${size}" height="${size}" fill="url(#glow)"/>
      <g style="mix-blend-mode:screen">${piece(crop.x, crop.y, s, 0, 0)}</g>
    </svg>`,
    "nyx-avatar.png",
  );
}

/** Banner de um personagem só: nome da marca à esquerda e o personagem à direita. */
function soloBanner(file: string, subtitle: string, character: string): void {
  const W = 1200;
  const H = 480;
  render(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}">
      <defs>
        <radialGradient id="glowR" cx="0.8" cy="0.4" r="0.6">
          <stop offset="0" stop-color="#3B82F6" stop-opacity="0.35"/><stop offset="1" stop-color="#3B82F6" stop-opacity="0"/>
        </radialGradient>
        <linearGradient id="brand" x1="0" y1="0" x2="1" y2="0">
          <stop offset="0" stop-color="#3B82F6"/><stop offset="1" stop-color="#22D3EE"/>
        </linearGradient>
        <linearGradient id="fadeL" x1="0" y1="0" x2="1" y2="0">
          <stop offset="0" stop-color="#fff" stop-opacity="0"/><stop offset="0.3" stop-color="#fff" stop-opacity="1"/>
        </linearGradient>
        <linearGradient id="fadeB" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0.7" stop-color="#fff" stop-opacity="1"/><stop offset="1" stop-color="#fff" stop-opacity="0"/>
        </linearGradient>
        <radialGradient id="soft" cx="0.5" cy="0.5" r="0.5">
          <stop offset="0.72" stop-color="#fff" stop-opacity="1"/><stop offset="1" stop-color="#fff" stop-opacity="0"/>
        </radialGradient>
      </defs>
      <rect width="${W}" height="${H}" fill="#0B1020"/>
      <rect width="${W}" height="${H}" fill="url(#glowR)"/>
      ${character}
      <text x="72" y="210" font-family="Sora" font-weight="700" font-size="104" letter-spacing="-2" fill="#F4F6FB">kernyx</text>
      <rect x="76" y="238" width="180" height="5" rx="2.5" fill="url(#brand)"/>
      <text x="76" y="290" font-family="Inter" font-weight="500" font-size="28" fill="#9FB3D1">${subtitle}</text>
    </svg>`,
    file,
  );
}

{
  // Kex: o rosto, com as bordas sumindo no fundo.
  const s = 480 / 700;
  const x = 1200 - 640 * s + 20;
  soloBanner(
    "banner-kex.png",
    "Kex · a loja do seu servidor",
    `<mask id="mk"><rect x="${x}" width="${1200 - x}" height="480" fill="url(#fadeL)"/></mask>
     <mask id="mkb"><rect width="1200" height="480" fill="url(#fadeB)"/></mask>
     <g mask="url(#mkb)"><g mask="url(#mk)">${piece(548, 0, s, x, 0)}</g></g>`,
  );
  // Nyx: grande, à direita, brilhando.
  soloBanner(
    "banner-nyx.png",
    "Nyx · a segurança do seu servidor",
    `<mask id="mn"><ellipse cx="900" cy="250" rx="210" ry="250" fill="url(#soft)"/></mask>
     <g mask="url(#mn)" style="mix-blend-mode:screen">${piece(750, 740, 0.95, 900 - (885 - 750) * 0.95, 250 - (990 - 740) * 0.95)}</g>`,
  );
}
