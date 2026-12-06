// Ícones do painel: desenhados aqui (traço de 1,6 em 24×24, mostrados a 16 px), num <symbol> só por página
// e usados com <use>. Nada de emoji nem de fonte de ícones de fora.
import { html, raw, type SafeHtml } from "../html.js";

const PATHS = {
  home: '<path d="M4 10.5 12 4l8 6.5V19a1 1 0 0 1-1 1h-4.5v-5.5h-5V20H5a1 1 0 0 1-1-1z"/>',
  receipt: '<path d="M6 3.5h12v17l-3-1.8-3 1.8-3-1.8-3 1.8zM9 8.5h6M9 12h6M9 15.5h3.5"/>',
  users: '<path d="M9 11a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7zM2.5 20c.6-3.4 3.2-5.5 6.5-5.5s5.9 2.1 6.5 5.5M16 4.3a3.5 3.5 0 0 1 0 6.4M18 14.8c1.9.7 3.1 2.5 3.5 5.2"/>',
  box: '<path d="m12 3.5 7.5 4v9L12 20.5l-7.5-4v-9zM4.8 7.7 12 11.5l7.2-3.8M12 11.5v9"/>',
  tag: '<path d="M3.5 12.2V4.5a1 1 0 0 1 1-1h7.7l8.3 8.3-8.7 8.7zM8.2 8.2h.01"/>',
  chat: '<path d="M4.5 5.5h15v10h-8l-4.5 3.5v-3.5h-2.5z"/>',
  star: '<path d="m12 4 2.4 4.9 5.4.8-3.9 3.8.9 5.4L12 16.4l-4.8 2.5.9-5.4-3.9-3.8 5.4-.8z"/>',
  gift: '<path d="M4 9.5h16v3H4zM5.5 12.5V20h13v-7.5M12 9.5V20M12 9.5S10.8 5 8.6 5 6.2 7.9 8.5 9.5M12 9.5S13.2 5 15.4 5s2.4 2.9.1 4.5"/>',
  list: '<path d="M9 6.5h11M9 12h11M9 17.5h11M4.5 6.5h.01M4.5 12h.01M4.5 17.5h.01"/>',
  shield: '<path d="M12 3.5 19 6v5.5c0 4.3-2.9 7.6-7 9-4.1-1.4-7-4.7-7-9V6z"/>',
  gear: '<path d="M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6z"/><path d="M19.4 13.5a7.6 7.6 0 0 0 0-3l2-1.5-2-3.4-2.3.9a7.5 7.5 0 0 0-2.6-1.5L14 2.5h-4l-.5 2.5a7.5 7.5 0 0 0-2.6 1.5l-2.3-.9-2 3.4 2 1.5a7.6 7.6 0 0 0 0 3l-2 1.5 2 3.4 2.3-.9a7.5 7.5 0 0 0 2.6 1.5l.5 2.5h4l.5-2.5a7.5 7.5 0 0 0 2.6-1.5l2.3.9 2-3.4z"/>',
  updown: '<path d="m8 9.5 4-4 4 4M8 14.5l4 4 4-4"/>',
  chev: '<path d="m9.5 6 6 6-6 6"/>',
  back: '<path d="m14.5 6-6 6 6 6"/>',
  alert: '<path d="M12 4 21 19.5H3zM12 10v4.5M12 17.2h.01"/>',
  info: '<path d="M12 20.5a8.5 8.5 0 1 0 0-17 8.5 8.5 0 0 0 0 17zM12 11v5M12 8h.01"/>',
  menu: '<path d="M4.5 7h15M4.5 12h15M4.5 17h15"/>',
  close: '<path d="m6.5 6.5 11 11M17.5 6.5l-11 11"/>',
  clock: '<path d="M12 20.5a8.5 8.5 0 1 0 0-17 8.5 8.5 0 0 0 0 17zM12 7.5V12l3 2"/>',
  check: '<path d="M12 20.5a8.5 8.5 0 1 0 0-17 8.5 8.5 0 0 0 0 17zM8.5 12.2l2.4 2.4 4.6-4.9"/>',
  x: '<path d="M12 20.5a8.5 8.5 0 1 0 0-17 8.5 8.5 0 0 0 0 17zM9.2 9.2l5.6 5.6M14.8 9.2l-5.6 5.6"/>',
  external: '<path d="M13.5 4.5h6v6M19.5 4.5l-8 8M17.5 13.5v5a1 1 0 0 1-1 1h-11a1 1 0 0 1-1-1v-11a1 1 0 0 1 1-1h5"/>',
  download: '<path d="M12 4v11M7.5 10.5 12 15l4.5-4.5M5 19.5h14"/>',
  logout: '<path d="M14.5 4.5h4a1 1 0 0 1 1 1v13a1 1 0 0 1-1 1h-4M10 16.5 5.5 12 10 7.5M5.5 12h10"/>',
  store: '<path d="M4 9.5 5.5 4.5h13L20 9.5M4 9.5v10h16v-10M4 9.5c0 1.7 1.3 2.5 2.7 2.5S9.3 11.2 9.3 9.5c0 1.7 1.3 2.5 2.7 2.5s2.7-.8 2.7-2.5c0 1.7 1.3 2.5 2.7 2.5S20 11.2 20 9.5M9.5 19.5v-5h5v5"/>',
  pulse: '<path d="M3.5 12h4l2-5 4 10 2-5h5"/>',
  rocket: '<path d="M14 4.5c2.8-.6 4.9-.3 5.5.1.4.6.7 2.7.1 5.5-.8 3.6-4.3 6.6-6.6 8l-3.6-3.6c1.4-2.3 4.4-5.8 8-6.6M9.4 14.6 5 13.8l2.8-3.3 3.2-.2M9.4 14.6l.8 4.4 3.3-2.8.2-3.2M14.5 9.5h.01M5 19c.4-1.6 1.2-2.6 2.5-3"/>',
  key: '<path d="M14.5 13a4.5 4.5 0 1 0-4.1-6.4A4.5 4.5 0 0 0 14.5 13zM11 11.5 4.5 18v1.5H7l.8-.8v-1.5h1.5l.8-.8v-1.5h1.5l1-1"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  search: '<path d="M11 18a7 7 0 1 0 0-14 7 7 0 0 0 0 14zM16 16l4 4"/>',
  lock: '<path d="M6.5 10.5h11v9h-11zM8.5 10.5V8a3.5 3.5 0 0 1 7 0v2.5"/>',
} as const;

export type IconName = keyof typeof PATHS;

/** O conjunto de ícones, uma vez por página (logo depois do <body>). */
export function iconSprite(): SafeHtml {
  return raw(
    `<svg class="sprite" width="0" height="0" aria-hidden="true" focusable="false">${Object.entries(PATHS)
      .map(([name, paths]) => `<symbol id="i-${name}" viewBox="0 0 24 24">${paths}</symbol>`)
      .join("")}</svg>`,
  );
}

export function icon(name: IconName, extra = ""): SafeHtml {
  return html`<svg class="i${extra ? ` ${extra}` : ""}" aria-hidden="true" focusable="false"><use href="#i-${name}"></use></svg>`;
}

/**
 * Logo do Discord (o "Clyde"), para o botão de entrar: branco sobre o "Blurple", como pedem as regras de
 * marca do Discord. Desenho com preenchimento, não traço.
 */
export function discordLogo(): SafeHtml {
  return raw(
    '<svg class="discord-logo" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path fill="currentColor" d="M20.32 4.37a19.8 19.8 0 0 0-4.89-1.52.07.07 0 0 0-.08.04c-.21.37-.44.86-.6 1.25a18.3 18.3 0 0 0-5.5 0 12.6 12.6 0 0 0-.62-1.25.08.08 0 0 0-.08-.04 19.7 19.7 0 0 0-4.89 1.52.07.07 0 0 0-.03.03C.53 9.05-.32 13.58.1 18.06c0 .02.01.04.03.05a19.9 19.9 0 0 0 5.99 3.03.08.08 0 0 0 .08-.03c.46-.63.87-1.3 1.23-1.99a.08.08 0 0 0-.04-.1 13.1 13.1 0 0 1-1.87-.9.08.08 0 0 1-.01-.13l.37-.29a.07.07 0 0 1 .08-.01c3.93 1.79 8.18 1.79 12.06 0a.07.07 0 0 1 .08.01l.37.29a.08.08 0 0 1-.01.13c-.6.35-1.22.65-1.87.9a.08.08 0 0 0-.04.1c.36.7.77 1.36 1.23 1.99a.08.08 0 0 0 .08.03 19.8 19.8 0 0 0 6-3.03.08.08 0 0 0 .03-.05c.5-5.18-.84-9.67-3.55-13.66a.06.06 0 0 0-.03-.03zM8.02 15.33c-1.18 0-2.16-1.09-2.16-2.42 0-1.33.96-2.42 2.16-2.42 1.21 0 2.18 1.1 2.16 2.42 0 1.33-.96 2.42-2.16 2.42zm7.98 0c-1.18 0-2.15-1.09-2.15-2.42 0-1.33.95-2.42 2.15-2.42 1.21 0 2.18 1.1 2.16 2.42 0 1.33-.95 2.42-2.16 2.42z"/></svg>',
  );
}
