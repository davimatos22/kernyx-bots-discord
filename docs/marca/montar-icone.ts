// Ícone do servidor do Kernyx: o Kex e a Nyx juntos. Rode: npx tsx docs/marca/montar-icone.ts docs/marca/icone-servidor.png
import { readFileSync, writeFileSync } from "node:fs";
import { Resvg } from "@resvg/resvg-js";

const out = process.argv[2]!;
const b64 = (path: string) => `data:image/png;base64,${readFileSync(path).toString("base64")}`;
const kex = b64("docs/marca/kex-avatar.png");
const nyx = b64("site/img/nyx-luz.png");

const svg = `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="1024" height="1024" viewBox="0 0 1024 1024">
  <defs>
    <radialGradient id="bg" cx="58%" cy="40%" r="75%">
      <stop offset="0" stop-color="#14224d"/>
      <stop offset="0.6" stop-color="#0b1330"/>
      <stop offset="1" stop-color="#060a18"/>
    </radialGradient>
    <radialGradient id="fade" cx="50%" cy="46%" r="52%">
      <stop offset="0.62" stop-color="#fff" stop-opacity="1"/>
      <stop offset="1" stop-color="#fff" stop-opacity="0"/>
    </radialGradient>
    <mask id="kexMask" maskContentUnits="objectBoundingBox">
      <rect width="1" height="1" fill="url(#fade)"/>
    </mask>
    <radialGradient id="halo" cx="50%" cy="50%" r="50%">
      <stop offset="0" stop-color="#22d3ee" stop-opacity="0.38"/>
      <stop offset="1" stop-color="#22d3ee" stop-opacity="0"/>
    </radialGradient>
    <filter id="glow" x="-30%" y="-30%" width="160%" height="160%">
      <feGaussianBlur in="SourceAlpha" stdDeviation="14" result="b"/>
      <feFlood flood-color="#22d3ee" flood-opacity="0.75"/>
      <feComposite in2="b" operator="in" result="g"/>
      <feMerge><feMergeNode in="g"/><feMergeNode in="SourceGraphic"/></feMerge>
    </filter>
  </defs>
  <rect width="1024" height="1024" fill="url(#bg)"/>
  <image href="${kex}" x="215" y="110" width="920" height="920" mask="url(#kexMask)"/>
  <ellipse cx="255" cy="480" rx="250" ry="290" fill="url(#halo)"/>
  <image href="${nyx}" x="70" y="245" width="370" height="497" filter="url(#glow)"/>
</svg>`;

const png = new Resvg(svg, { fitTo: { mode: "width", value: 1024 } }).render().asPng();
writeFileSync(out, png);
console.log(out, png.length);
