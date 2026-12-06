# Personagens do Kernyx

**Kex + Nyx = Kernyx.**

- **Kex** é quem cuida das vendas (Kernyx Store): atende, monta o carrinho, mostra o PIX e entrega o pedido. É calmo, confiante e fala de um jeito próximo.
- **Nyx** é o espírito digital que protege o servidor (Kernyx Guard): faz a verificação, barra contas falsas e tranca tudo quando sente um ataque. É pequeno, misterioso e não fala, só brilha.

Cores da marca: azul `#3B82F6` → ciano `#22D3EE`, sobre azul-marinho escuro `#0B1020`.

---

## Como gerar as imagens

1. Use o **ChatGPT** (conta grátis já gera imagens) ou o **Bing Image Creator**.
2. Comece pelo **texto 1** (folha do personagem). Gere 3 ou 4 vezes e escolha a melhor. Confira se as mãos, os olhos e o rosto saíram certos.
3. Para os outros textos, **continue na mesma conversa** e comece com: *"Usando exatamente os mesmos personagens da imagem que você gerou acima, ..."*. Isso mantém o Kex e a Nyx com a mesma cara.
4. Mande aqui no chat as imagens escolhidas, no tamanho original. Eu recorto, ajusto as cores, coloco o logo e aplico no bot e no site.

Os textos estão em inglês porque os geradores de imagem acertam mais assim. É só copiar e colar.

---

## Descrição fixa (já está dentro de cada texto)

> **Kex:** a 19-year-old anime boy with a calm, confident smile, messy short hair in a blue-to-cyan gradient (#3B82F6 to #22D3EE), one eye with a faint glowing cyan ring in the iris, wearing an oversized black techwear jacket with thin cyan piping and a small simple geometric patch on the chest, black fingerless gloves, wireless headphones resting around his neck.
>
> **Nyx:** a small floating digital spirit creature about the size of a cat, made of soft glowing cyan light, round body with two small pointed wisp-like ears, big simple white eyes and no mouth, a glowing blue hexagonal core in the middle of its chest, and a short trail of light particles instead of legs. Cute but mysterious.
>
> **Style:** modern anime illustration, clean bold lineart, two-tone cel shading, flat vibrant colors, limited palette of dark navy, black, white, blue and cyan. Not 3D, not realistic, no glossy plastic look, no text, no letters, no watermark.

---

## 1. Folha do personagem (gere esta primeiro)

```
Character reference sheet of two characters, Kex and Nyx, on a plain dark navy background (#0B1020). Show Kex in a front view full body pose and a separate close-up of his face, with Nyx floating next to his shoulder. Kex: a 19-year-old anime boy with a calm, confident smile, messy short hair in a blue-to-cyan gradient (#3B82F6 to #22D3EE), one eye with a faint glowing cyan ring in the iris, wearing an oversized black techwear jacket with thin cyan piping and a small simple geometric patch on the chest, black fingerless gloves, wireless headphones resting around his neck. Nyx: a small floating digital spirit creature about the size of a cat, made of soft glowing cyan light, round body with two small pointed wisp-like ears, big simple white eyes and no mouth, a glowing blue hexagonal core in the middle of its chest, and a short trail of light particles instead of legs. Style: modern anime illustration, clean bold lineart, two-tone cel shading, flat vibrant colors, limited palette of dark navy, black, white, blue and cyan. Not 3D, not realistic, no glossy plastic look, no text, no letters, no watermark.
```

## 2. Foto de perfil do bot

```
Square portrait for a profile picture: Kex from the chest up, centered, looking at the viewer with a friendly, confident smile, with Nyx floating just beside his cheek. Leave empty margin around his head so the picture still works when cropped into a circle. Plain dark navy background (#0B1020) with a soft cyan glow behind him. Same characters, same outfit and same colors as the reference sheet. Style: modern anime illustration, clean bold lineart, two-tone cel shading, flat vibrant colors. Not 3D, not realistic, no text, no letters, no watermark.
```

## 3. Banner (perfil do bot e topo do site)

```
Wide horizontal banner in 3:1 format. Kex on the right side, relaxed, holding a smartphone whose screen shows a simple square QR code shape glowing cyan. Nyx floating on the left third, small. Keep the center and the left side mostly empty dark navy space (#0B1020) for a logo to be added later. Subtle floating light particles in blue and cyan. Same characters, same outfit and same colors as the reference sheet. Style: modern anime illustration, clean bold lineart, two-tone cel shading, flat vibrant colors. Not 3D, not realistic, no text, no letters, no watermark.
```

## 4. Nyx sozinha (ícone do Kernyx Guard)

```
Nyx alone, centered, front view, gentle happy expression with her eyes slightly curved, her hexagonal core glowing brightly. Sticker style with a thick white outline, on a plain dark navy background (#0B1020). Same creature and same colors as the reference sheet. Style: modern anime illustration, clean bold lineart, two-tone cel shading, flat vibrant colors. Not 3D, no text, no watermark.
```

## 5. Figurinhas (viram emojis do bot)

```
Sticker sheet of a chibi version of Kex (big head, small body) showing 6 expressions in a 3x2 grid: happy giving a thumbs up, winking, thinking with a hand on his chin, surprised, celebrating with confetti, and sleeping with Nyx resting on his head. Each sticker has a thick white outline, evenly spaced on a plain dark navy background (#0B1020). Same character, same outfit and same colors as the reference sheet. Style: modern anime illustration, clean bold lineart, two-tone cel shading, flat vibrant colors. Not 3D, no text, no letters, no watermark.
```

---

## Para não ficar com cara de IA

- Escolha a versão com **menos detalhes estranhos**: dedos a mais, olhos diferentes um do outro, enfeites sem sentido.
- Se aparecer letra ou texto na imagem, peça de novo com *"no text"*. O nome e o logo eu coloco depois, com a fonte da marca.
- Se o estilo ficar brilhante demais ou com cara de 3D, peça: *"flatter colors, simpler shading, cleaner lines"*.
- Se um detalhe sair errado, peça só aquela mudança na mesma conversa (ex.: *"same image, but make the hair shorter"*). É melhor do que gerar tudo de novo.

---

## Imagens prontas

- `ficha-kex-nyx.png`: ficha original gerada no ChatGPT (fonte de tudo).
- `kex-avatar.png`: foto de perfil do bot e ícone do aplicativo.
- `banner-perfil.png`: banner do perfil do bot.
- `nyx.png`: a Nyx recortada (ícone do Kernyx Guard).

Para refazer depois de trocar a ficha: `npx tsx docs/marca/montar-marca.ts`.
