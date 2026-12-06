// Gera as imagens do site (site/img) a partir da marca e do próprio bot.
// Uso: npx tsx site/gerar-imagens.ts
import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { Resvg } from "@resvg/resvg-js";
import { PNG } from "pngjs";
import QRCode from "qrcode";
import { renderCaptchaPng } from "../src/modules/security/captcha.js";
import { renderBannerPng } from "../src/modules/branding/render.js";

const OUT = "site/img";
mkdirSync(OUT, { recursive: true });

const ficha = readFileSync("docs/marca/ficha-kex-nyx.png");
const fichaUri = `data:image/png;base64,${ficha.toString("base64")}`;

function render(svg: string, file: string): void {
  const png = new Resvg(svg).render().asPng();
  writeFileSync(`${OUT}/${file}`, png);
  console.log(`✔ ${file} (${Math.round(png.length / 1024)} KB)`);
}

// Retrato do Kex (quadro do rosto da ficha), menor para a página.
render(
  `<svg xmlns="http://www.w3.org/2000/svg" width="640" height="700" viewBox="548 0 640 700">
    <image href="${fichaUri}" width="1214" height="1295"/>
  </svg>`,
  "kex-retrato.png",
);

// Nyx sem fundo, maior que a do bot (cor para transparência sobre o fundo da ficha).
{
  const src = PNG.sync.read(ficha);
  const crop = { x: 700, y: 740, w: 380, h: 510 };
  const bg = [0, 1, 2].map((c) => {
    const v: number[] = [];
    for (let y = 2; y < 42; y++) for (let x = 2; x < 42; x++) v.push(src.data[(y * src.width + x) * 4 + c]!);
    return v.sort((a, b) => a - b)[v.length >> 1]!;
  });
  const out = new PNG({ width: crop.w, height: crop.h });
  for (let y = 0; y < crop.h; y++) {
    for (let x = 0; x < crop.w; x++) {
      const i = ((crop.y + y) * src.width + crop.x + x) * 4;
      const o = (y * crop.w + x) * 4;
      let alpha = 0;
      let distance = 0;
      for (let c = 0; c < 3; c++) {
        const p = src.data[i + c]!;
        const b = bg[c]!;
        distance = Math.max(distance, Math.abs(p - b));
        alpha = Math.max(alpha, p > b ? (p - b) / (255 - b) : p < b ? (b - p) / b : 0);
      }
      if (distance <= 26) alpha = 0;
      for (let c = 0; c < 3; c++) {
        out.data[o + c] = alpha > 0 ? Math.max(0, Math.min(255, Math.round((src.data[i + c]! - bg[c]!) / alpha + bg[c]!))) : 0;
      }
      out.data[o + 3] = Math.round(Math.max(0, Math.min(1, (alpha - 0.1) / 0.9)) * 255);
    }
  }
  writeFileSync(`${OUT}/nyx-luz.png`, PNG.sync.write(out));
  console.log("✔ nyx-luz.png");
}

// Fotos de perfil pequenas (mensagens recriadas do Discord).
for (const [name, file] of [
  ["avatar-kex.png", "docs/marca/kex-avatar.png"],
  ["avatar-nyx.png", "docs/marca/nyx-avatar.png"],
] as const) {
  render(
    `<svg xmlns="http://www.w3.org/2000/svg" width="96" height="96" viewBox="0 0 1024 1024">
      <image href="data:image/png;base64,${readFileSync(file).toString("base64")}" width="1024" height="1024"/>
    </svg>`,
    name,
  );
}

// Figurinhas do Kex (as mesmas que o bot usa).
for (const mood of ["joinha", "piscando", "pensando", "comemorando"]) {
  copyFileSync(`assets/characters/kex-${mood}.png`, `${OUT}/kex-${mood}.png`);
}

// Banner que o bot cria para um produto sem foto (exemplo do anúncio).
writeFileSync(
  `${OUT}/produto-exemplo.png`,
  renderBannerPng({
    label: "Assinaturas",
    title: "Plano VIP 30 dias",
    subtitle: "R$ 19,90",
    footer: "PIX · Compre direto pelo botão abaixo",
    accent: "#5865F2",
  }),
);
console.log("✔ produto-exemplo.png");

// Captcha da verificação, igual ao que a Nyx mostra.
writeFileSync(`${OUT}/captcha.png`, renderCaptchaPng("K7MX4"));
console.log("✔ captcha.png");

// QR code de exemplo (não é um PIX de verdade).
writeFileSync(
  `${OUT}/qr-exemplo.svg`,
  await QRCode.toString("Exemplo de QR code do Kernyx. Este nao e um PIX de verdade.", {
    type: "svg",
    margin: 1,
    color: { dark: "#0b1020", light: "#ffffff" },
  }),
);
console.log("✔ qr-exemplo.svg");
