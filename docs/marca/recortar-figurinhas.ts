// Recorta a cartela de figurinhas (docs/marca/figurinhas-kex.png, grade 3x2):
// tira o fundo escuro (deixa transparente, inclusive o brilho em volta) e salva
// cada figurinha inteira, um recorte quadrado para emoji e a versão que o bot usa
// ao lado das mensagens (assets/characters/kex-<expressão>.png).
// Uso: npx tsx docs/marca/recortar-figurinhas.ts
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { Resvg } from "@resvg/resvg-js";
import { PNG } from "pngjs";

const DIR = "docs/marca";
const OUT = `${DIR}/figurinhas`;
const NAMES = ["joinha", "piscando", "pensando", "surpreso", "comemorando", "dormindo"];
const COLS = 3;
const ROWS = 2;

const sheet = PNG.sync.read(readFileSync(`${DIR}/figurinhas-kex.png`));
const { width: W, height: H, data } = sheet;
const at = (x: number, y: number) => (y * W + x) * 4;

// Cor do fundo: média dos cantos.
const corners = [at(2, 2), at(W - 3, 2), at(2, H - 3), at(W - 3, H - 3)];
const bg = [0, 1, 2].map((c) => Math.round(corners.reduce((sum, i) => sum + data[i + c]!, 0) / corners.length)) as [number, number, number];

/** O contorno branco da figurinha segura o preenchimento: tudo fora dele vira transparente. */
function isOutline(i: number): boolean {
  return Math.min(data[i]!, data[i + 1]!, data[i + 2]!) >= 170;
}

/** Distância (maior diferença entre canais) até a cor do fundo. */
function bgDistance(i: number): number {
  return Math.max(...[0, 1, 2].map((c) => Math.abs(data[i + c]! - bg[c]!)));
}

/** Diferença até a cor do fundo abaixo disso é só a textura do fundo: vira transparente. */
const NOISE = 26;

/** "Cor para transparência": separa o brilho do fundo escuro (como no GIMP). */
function colorToAlpha(i: number): [number, number, number, number] {
  if (bgDistance(i) <= NOISE) return [0, 0, 0, 0];
  let alpha = 0;
  for (let c = 0; c < 3; c++) {
    const p = data[i + c]!;
    const b = bg[c]!;
    const a = p > b ? (p - b) / (255 - b) : p < b ? (b - p) / b : 0;
    alpha = Math.max(alpha, a);
  }
  if (alpha <= 0.02) return [0, 0, 0, 0];
  const rgb = [0, 1, 2].map((c) => Math.max(0, Math.min(255, Math.round((data[i + c]! - bg[c]!) / alpha + bg[c]!))));
  // Some com o resto da textura perto do limite, sem cortar o brilho.
  const soft = Math.max(0, Math.min(1, (alpha - 0.1) / 0.9));
  return [rgb[0]!, rgb[1]!, rgb[2]!, Math.round(soft * 255)];
}

function render(svg: string): Buffer {
  return new Resvg(svg).render().asPng();
}

mkdirSync(OUT, { recursive: true });
mkdirSync("assets/characters", { recursive: true });
const cellW = Math.floor(W / COLS);
const cellH = Math.floor(H / ROWS);
let previewItems = "";

NAMES.forEach((name, index) => {
  const x0 = (index % COLS) * cellW;
  const y0 = Math.floor(index / COLS) * cellH;
  const out = new PNG({ width: cellW, height: cellH });
  out.data.set(Buffer.alloc(cellW * cellH * 4, 0));

  // O contorno é engrossado em 2 px para fechar falhas pequenas (senão o recorte vaza para dentro).
  const barrier = new Uint8Array(cellW * cellH);
  const GROW = 2;
  for (let y = 0; y < cellH; y++) {
    for (let x = 0; x < cellW; x++) {
      if (!isOutline(at(x0 + x, y0 + y))) continue;
      for (let dy = -GROW; dy <= GROW; dy++) {
        for (let dx = -GROW; dx <= GROW; dx++) {
          const nx = x + dx;
          const ny = y + dy;
          if (nx >= 0 && ny >= 0 && nx < cellW && ny < cellH) barrier[ny * cellW + nx] = 1;
        }
      }
    }
  }

  // Preenche a partir das bordas da célula, sem atravessar o contorno.
  const outside = new Uint8Array(cellW * cellH);
  const stack: number[] = [];
  for (let x = 0; x < cellW; x++) stack.push(x, 0, x, cellH - 1);
  for (let y = 0; y < cellH; y++) stack.push(0, y, cellW - 1, y);
  while (stack.length > 0) {
    const y = stack.pop()!;
    const x = stack.pop()!;
    if (x < 0 || y < 0 || x >= cellW || y >= cellH) continue;
    const k = y * cellW + x;
    if (outside[k] || barrier[k]) continue;
    outside[k] = 1;
    stack.push(x + 1, y, x - 1, y, x, y + 1, x, y - 1);
  }
  // Devolve ao lado de fora a faixa de fundo que o engrossamento cobriu.
  for (let pass = 0; pass < GROW + 1; pass++) {
    const add: number[] = [];
    for (let y = 1; y < cellH - 1; y++) {
      for (let x = 1; x < cellW - 1; x++) {
        const k = y * cellW + x;
        if (outside[k] || isOutline(at(x0 + x, y0 + y))) continue;
        const touches = outside[k - 1] || outside[k + 1] || outside[k - cellW] || outside[k + cellW];
        if (touches && bgDistance(at(x0 + x, y0 + y)) <= 90) add.push(k);
      }
    }
    for (const k of add) outside[k] = 1;
  }

  let minX = cellW;
  let minY = cellH;
  let maxX = 0;
  let maxY = 0;
  for (let y = 0; y < cellH; y++) {
    for (let x = 0; x < cellW; x++) {
      const src = at(x0 + x, y0 + y);
      const dst = (y * cellW + x) * 4;
      const px = outside[y * cellW + x] ? colorToAlpha(src) : [data[src]!, data[src + 1]!, data[src + 2]!, 255];
      out.data[dst] = px[0]!;
      out.data[dst + 1] = px[1]!;
      out.data[dst + 2] = px[2]!;
      out.data[dst + 3] = px[3]!;
      if (px[3]! > 24) {
        minX = Math.min(minX, x);
        minY = Math.min(minY, y);
        maxX = Math.max(maxX, x);
        maxY = Math.max(maxY, y);
      }
    }
  }

  // Figurinha inteira, recortada no que aparece.
  const pad = 6;
  const bx = Math.max(0, minX - pad);
  const by = Math.max(0, minY - pad);
  const bw = Math.min(cellW, maxX + pad) - bx;
  const bh = Math.min(cellH, maxY + pad) - by;
  const full = new PNG({ width: bw, height: bh });
  PNG.bitblt(out, full, bx, by, bw, bh, 0, 0);
  const fullPng = PNG.sync.write(full);
  writeFileSync(`${OUT}/kex-${name}.png`, fullPng);

  // Versão usada pelo bot (imagem ao lado das mensagens): quadrada, 256x256, fundo transparente.
  const square = Math.max(bw, bh);
  const asset = render(
    `<svg xmlns="http://www.w3.org/2000/svg" width="256" height="256" viewBox="0 0 ${square} ${square}">
      <image href="data:image/png;base64,${fullPng.toString("base64")}" x="${(square - bw) / 2}" y="${(square - bh) / 2}" width="${bw}" height="${bh}"/>
    </svg>`,
  );
  writeFileSync(`assets/characters/kex-${name}.png`, asset);

  // Emoji: quadrado de cima (rosto e mãos), reduzido para 128x128.
  const side = Math.min(bw, bh);
  const href = `data:image/png;base64,${fullPng.toString("base64")}`;
  const emoji = render(
    `<svg xmlns="http://www.w3.org/2000/svg" width="128" height="128" viewBox="0 0 ${side} ${side}">
      <image href="${href}" x="${(side - bw) / 2}" y="0" width="${bw}" height="${bh}"/>
    </svg>`,
  );
  writeFileSync(`${OUT}/emoji-kex-${name}.png`, emoji);
  console.log(`✔ ${name} (${bw}x${bh}, emoji ${Math.round(emoji.length / 1024)} KB)`);

  // Pré-visualização: emoji grande e pequeno, nos fundos escuro e claro do Discord.
  const e64 = `data:image/png;base64,${emoji.toString("base64")}`;
  const px = 30 + index * 150;
  previewItems += `
    <rect x="${px - 10}" y="20" width="140" height="200" fill="#313338"/>
    <image href="${e64}" x="${px}" y="30" width="96" height="96"/>
    <text x="${px}" y="170" font-size="15" fill="#dbdee1">ok <tspan dy="0"> </tspan></text>
    <image href="${e64}" x="${px + 24}" y="152" width="22" height="22"/>
    <rect x="${px - 10}" y="230" width="140" height="200" fill="#ffffff"/>
    <image href="${e64}" x="${px}" y="240" width="96" height="96"/>
    <text x="${px}" y="380" font-size="15" fill="#313338">ok</text>
    <image href="${e64}" x="${px + 24}" y="362" width="22" height="22"/>`;
});

writeFileSync(
  `${OUT}/previa.png`,
  render(`<svg xmlns="http://www.w3.org/2000/svg" width="940" height="450"><rect width="940" height="450" fill="#1e1f22"/>${previewItems}</svg>`),
);
console.log("✔ previa.png");

// ---------------------------------------------------------------------
// Nyx (da ficha dos personagens): ela é só luz sobre o fundo escuro, então
// a "cor para transparência" na imagem toda já separa ela do fundo.
// ---------------------------------------------------------------------
{
  const ficha = PNG.sync.read(readFileSync(`${DIR}/ficha-kex-nyx.png`));
  const crop = { x: 700, y: 740, w: 380, h: 510 };
  // Cor do fundo: mediana de um pedaço do canto (o fundo tem uma leve textura).
  const fbg = [0, 1, 2].map((c) => {
    const values: number[] = [];
    for (let y = 2; y < 42; y++) for (let x = 2; x < 42; x++) values.push(ficha.data[(y * ficha.width + x) * 4 + c]!);
    return values.sort((a, b) => a - b)[values.length >> 1]!;
  });
  const nyx = new PNG({ width: crop.w, height: crop.h });
  for (let y = 0; y < crop.h; y++) {
    for (let x = 0; x < crop.w; x++) {
      const i = ((crop.y + y) * ficha.width + crop.x + x) * 4;
      const o = (y * crop.w + x) * 4;
      let alpha = 0;
      let distance = 0;
      for (let c = 0; c < 3; c++) {
        const p = ficha.data[i + c]!;
        const b = fbg[c]!;
        distance = Math.max(distance, Math.abs(p - b));
        alpha = Math.max(alpha, p > b ? (p - b) / (255 - b) : p < b ? (b - p) / b : 0);
      }
      if (distance <= NOISE) alpha = 0;
      const soft = Math.max(0, Math.min(1, (alpha - 0.1) / 0.9));
      for (let c = 0; c < 3; c++) {
        nyx.data[o + c] = alpha > 0 ? Math.max(0, Math.min(255, Math.round((ficha.data[i + c]! - fbg[c]!) / alpha + fbg[c]!))) : 0;
      }
      nyx.data[o + 3] = Math.round(soft * 255);
    }
  }
  const png = PNG.sync.write(nyx);
  const side = Math.max(crop.w, crop.h);
  writeFileSync(
    "assets/characters/nyx-neutra.png",
    render(
      `<svg xmlns="http://www.w3.org/2000/svg" width="256" height="256" viewBox="0 0 ${side} ${side}">
        <image href="data:image/png;base64,${png.toString("base64")}" x="${(side - crop.w) / 2}" y="0" width="${crop.w}" height="${crop.h}"/>
      </svg>`,
    ),
  );
  console.log("✔ nyx-neutra");
}
