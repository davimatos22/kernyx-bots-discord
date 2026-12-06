// Captcha em imagem (PNG) desenhado aqui mesmo, sem serviços externos.
// Usa só letras e números que não se confundem (nada de S/5, Z/2, B/8, O/0).
import { randomInt } from "node:crypto";
import pngjs from "pngjs";

const { PNG } = pngjs;

export const CAPTCHA_ALPHABET = "3479ACDEFHJKMNPRTWXY";
export const CAPTCHA_LENGTH = 5;

// Letras 5x7: "#" = pixel aceso.
const FONT: Record<string, string[]> = {
  "3": ["####.", "....#", "....#", ".###.", "....#", "....#", "####."],
  "4": ["...#.", "..##.", ".#.#.", "#..#.", "#####", "...#.", "...#."],
  "7": ["#####", "....#", "...#.", "..#..", ".#...", ".#...", ".#..."],
  "9": [".###.", "#...#", "#...#", ".####", "....#", "...#.", ".##.."],
  A: [".###.", "#...#", "#...#", "#####", "#...#", "#...#", "#...#"],
  C: [".###.", "#...#", "#....", "#....", "#....", "#...#", ".###."],
  D: ["###..", "#..#.", "#...#", "#...#", "#...#", "#..#.", "###.."],
  E: ["#####", "#....", "#....", "####.", "#....", "#....", "#####"],
  F: ["#####", "#....", "#....", "####.", "#....", "#....", "#...."],
  H: ["#...#", "#...#", "#...#", "#####", "#...#", "#...#", "#...#"],
  J: ["..###", "...#.", "...#.", "...#.", "...#.", "#..#.", ".##.."],
  K: ["#...#", "#..#.", "#.#..", "##...", "#.#..", "#..#.", "#...#"],
  M: ["#...#", "##.##", "#.#.#", "#.#.#", "#...#", "#...#", "#...#"],
  N: ["#...#", "#...#", "##..#", "#.#.#", "#..##", "#...#", "#...#"],
  P: ["####.", "#...#", "#...#", "####.", "#....", "#....", "#...."],
  R: ["####.", "#...#", "#...#", "####.", "#.#..", "#..#.", "#...#"],
  T: ["#####", "..#..", "..#..", "..#..", "..#..", "..#..", "..#.."],
  W: ["#...#", "#...#", "#...#", "#.#.#", "#.#.#", "#.#.#", ".#.#."],
  X: ["#...#", "#...#", ".#.#.", "..#..", ".#.#.", "#...#", "#...#"],
  Y: ["#...#", "#...#", ".#.#.", "..#..", "..#..", "..#..", "..#.."],
};

export function generateCaptchaCode(length = CAPTCHA_LENGTH): string {
  let code = "";
  for (let i = 0; i < length; i++) code += CAPTCHA_ALPHABET[randomInt(CAPTCHA_ALPHABET.length)];
  return code;
}

/** Normaliza o que a pessoa digitou: maiúsculas, sem espaços. */
export function normalizeCaptchaAnswer(input: string): string {
  return input.toUpperCase().replace(/\s+/g, "");
}

const WIDTH = 280;
const HEIGHT = 96;
const SCALE = 6;

type Rgb = [number, number, number];

export function renderCaptchaPng(code: string): Buffer {
  const png = new PNG({ width: WIDTH, height: HEIGHT });
  const set = (x: number, y: number, [r, g, b]: Rgb) => {
    if (x < 0 || y < 0 || x >= WIDTH || y >= HEIGHT) return;
    const i = (y * WIDTH + x) * 4;
    png.data[i] = r;
    png.data[i + 1] = g;
    png.data[i + 2] = b;
    png.data[i + 3] = 255;
  };

  // Fundo claro com leve variação.
  for (let y = 0; y < HEIGHT; y++) {
    for (let x = 0; x < WIDTH; x++) {
      const shade = 232 + randomInt(18);
      set(x, y, [shade, shade - randomInt(8), 255 - randomInt(14)]);
    }
  }

  // Letras com cor, posição e inclinação diferentes.
  const glyphWidth = 5 * SCALE;
  const step = Math.floor((WIDTH - 24) / code.length);
  [...code].forEach((char, index) => {
    const glyph = FONT[char];
    if (!glyph) return;
    const color: Rgb = [20 + randomInt(90), 20 + randomInt(70), 60 + randomInt(110)];
    const originX = 12 + index * step + randomInt(Math.max(1, step - glyphWidth));
    const originY = 10 + randomInt(HEIGHT - 7 * SCALE - 18);
    const slant = (randomInt(61) - 30) / 100; // inclinação entre -0,3 e 0,3
    glyph.forEach((rowBits, row) => {
      [...rowBits].forEach((bit, col) => {
        if (bit !== "#") return;
        for (let dy = 0; dy < SCALE; dy++) {
          const y = originY + row * SCALE + dy;
          const shift = Math.round((y - originY - 3.5 * SCALE) * slant);
          for (let dx = 0; dx < SCALE; dx++) set(originX + col * SCALE + dx + shift, y, color);
        }
      });
    });
  });

  // Riscos por cima das letras.
  for (let line = 0; line < 5; line++) {
    let x0 = randomInt(WIDTH);
    let y0 = randomInt(HEIGHT);
    const x1 = randomInt(WIDTH);
    const y1 = randomInt(HEIGHT);
    const color: Rgb = [80 + randomInt(120), 80 + randomInt(120), 80 + randomInt(120)];
    const dx = Math.abs(x1 - x0);
    const dy = -Math.abs(y1 - y0);
    const sx = x0 < x1 ? 1 : -1;
    const sy = y0 < y1 ? 1 : -1;
    let err = dx + dy;
    for (;;) {
      set(x0, y0, color);
      set(x0, y0 + 1, color);
      if (x0 === x1 && y0 === y1) break;
      const e2 = 2 * err;
      if (e2 >= dy) {
        err += dy;
        x0 += sx;
      }
      if (e2 <= dx) {
        err += dx;
        y0 += sy;
      }
    }
  }

  // Pontos soltos.
  for (let dot = 0; dot < 900; dot++) {
    set(randomInt(WIDTH), randomInt(HEIGHT), [randomInt(200), randomInt(200), randomInt(200)]);
  }

  return PNG.sync.write(png);
}
