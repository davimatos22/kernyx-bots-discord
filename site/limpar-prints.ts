// Prepara os prints reais do Discord para o site: recorta só as mensagens do bot e desfoca nomes de pessoas.
// Os originais (com nomes) não ficam no projeto. Uso: npx tsx site/limpar-prints.ts PASTA_DOS_ORIGINAIS
// A pasta precisa ter painel.png, compra-confirmada.png, boas-vindas.png, pix.png, verificacao.png e anuncio-plano.png.
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { Resvg } from "@resvg/resvg-js";
import QRCode from "qrcode";

const from = process.argv[2];
if (!from) throw new Error("Informe a pasta dos prints originais.");
const out = join("site", "img", "prints");

type Box = { x: number; y: number; w: number; h: number };
interface Piece {
  /** Parte do print original. */
  src: Box;
  /** Onde ela fica na imagem final. */
  at: { x: number; y: number };
  /** Cantos arredondados do recorte (cartões do Discord). */
  rx?: number;
}

/** Por cima do print, já na posição final (ex.: um QR code de exemplo no lugar do QR de verdade). */
type Cover = Box & { svg: string };

function render(file: string, size: { w: number; h: number }, pieces: Piece[], blur: Box[] = [], covers: Cover[] = []): void {
  const png = readFileSync(join(from!, file));
  const href = `data:image/png;base64,${png.toString("base64")}`;
  const defs: string[] = ['<filter id="blur" x="-20%" y="-20%" width="140%" height="140%"><feGaussianBlur stdDeviation="7"/></filter>'];
  const body: string[] = [];
  pieces.forEach((p, i) => {
    defs.push(`<clipPath id="c${i}"><rect x="${p.at.x}" y="${p.at.y}" width="${p.src.w}" height="${p.src.h}" rx="${p.rx ?? 0}"/></clipPath>`);
    const dx = p.at.x - p.src.x;
    const dy = p.at.y - p.src.y;
    body.push(`<g clip-path="url(#c${i})"><image href="${href}" x="${dx}" y="${dy}"/></g>`);
    // Nomes: a mesma imagem desfocada, só dentro da área do nome.
    blur.forEach((b, j) => {
      const inside = b.x >= p.src.x && b.y >= p.src.y && b.x + b.w <= p.src.x + p.src.w && b.y + b.h <= p.src.y + p.src.h;
      if (!inside) return;
      defs.push(`<clipPath id="b${i}_${j}"><rect x="${b.x + dx}" y="${b.y + dy}" width="${b.w}" height="${b.h}" rx="4"/></clipPath>`);
      body.push(`<g clip-path="url(#b${i}_${j})"><image href="${href}" x="${dx}" y="${dy}" filter="url(#blur)"/></g>`);
    });
  });
  for (const c of covers) {
    body.push(`<image href="data:image/svg+xml;base64,${Buffer.from(c.svg).toString("base64")}" x="${c.x}" y="${c.y}" width="${c.w}" height="${c.h}"/>`);
  }
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${size.w}" height="${size.h}"><defs>${defs.join("")}</defs>${body.join("")}</svg>`;
  writeFileSync(join(out, file), new Resvg(svg).render().asPng());
  console.log(`${file}: ${size.w}x${size.h}`);
}

// Painel: sem a linha "fulano usou /painel" e sem o rodapé "Só você pode ver esta mensagem".
render("painel.png", { w: 680, h: 771 }, [{ src: { x: 0, y: 22, w: 680, h: 771 }, at: { x: 0, y: 0 } }]);

// Compra: os três cartões do bot, sem as linhas que marcam o comprador.
render("compra-confirmada.png", { w: 600, h: 657 }, [
  { src: { x: 46, y: 16, w: 524, h: 119 }, at: { x: 0, y: 0 }, rx: 8 },
  { src: { x: 46, y: 143, w: 524, h: 141 }, at: { x: 0, y: 128 }, rx: 8 },
  { src: { x: 46, y: 322, w: 600, h: 380 }, at: { x: 0, y: 277 }, rx: 8 },
]);

// Boas-vindas: nome da pessoa desfocado na imagem e na menção.
render(
  "boas-vindas.png",
  { w: 665, h: 356 },
  [{ src: { x: 0, y: 0, w: 665, h: 356 }, at: { x: 0, y: 0 } }],
  [
    { x: 248, y: 122, w: 100, h: 50 },
    { x: 206, y: 242, w: 70, h: 28 },
  ],
);

// PIX: o "copia e cola" desfocado e, no lugar do QR de verdade, um QR de exemplo (os dois têm a chave PIX,
// o nome e a cidade de quem recebe, e o QR de verdade funcionaria). Sem o "(editado)" do rodapé.
const exampleQr = await QRCode.toString("Exemplo de QR code do Kernyx. Este nao e um PIX de verdade.", {
  type: "svg",
  margin: 2,
  color: { dark: "#000000", light: "#ffffff" },
});
render(
  "pix.png",
  { w: 670, h: 1064 },
  [{ src: { x: 0, y: 0, w: 670, h: 1064 }, at: { x: 0, y: 0 } }],
  [{ x: 84, y: 877, w: 566, h: 88 }],
  [{ x: 92, y: 499, w: 334, h: 334, svg: exampleQr }],
);

// Verificação e anúncio: sem o "(editado)" do rodapé.
render("verificacao.png", { w: 665, h: 460 }, [{ src: { x: 0, y: 0, w: 665, h: 460 }, at: { x: 0, y: 0 } }]);
render("anuncio-plano.png", { w: 675, h: 683 }, [{ src: { x: 0, y: 0, w: 675, h: 683 }, at: { x: 0, y: 0 } }]);
