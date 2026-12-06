// Datas no fuso horário da loja (sem bibliotecas externas).

function partsIn(date: Date, timeZone: string): { y: number; m: number; d: number; h: number; mi: number; s: number } {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    hourCycle: "h23",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  }).formatToParts(date);
  const get = (type: string) => Number(parts.find((p) => p.type === type)?.value ?? 0);
  return { y: get("year"), m: get("month"), d: get("day"), h: get("hour"), mi: get("minute"), s: get("second") };
}

/** Diferença (ms) entre o horário local do fuso e o UTC naquele instante. */
function offsetMs(date: Date, timeZone: string): number {
  const p = partsIn(date, timeZone);
  const asUtc = Date.UTC(p.y, p.m - 1, p.d, p.h, p.mi, p.s);
  return asUtc - Math.floor(date.getTime() / 1000) * 1000;
}

/** Meia-noite (no fuso informado) do dia de `date`, `daysAgo` dias atrás. */
export function startOfDay(date: Date, timeZone: string, daysAgo = 0): Date {
  const p = partsIn(date, timeZone);
  const localMidnight = Date.UTC(p.y, p.m - 1, p.d - daysAgo);
  return new Date(localMidnight - offsetMs(date, timeZone));
}

/** Chave do dia no fuso (ex.: "2026-10-07"), para agrupar valores por dia. */
export function dayKey(date: Date, timeZone: string): string {
  const p = partsIn(date, timeZone);
  return `${p.y}-${String(p.m).padStart(2, "0")}-${String(p.d).padStart(2, "0")}`;
}

/** "07/10" a partir de "2026-10-07". */
export function shortDayLabel(key: string): string {
  const [, m = "", d = ""] = key.split("-");
  return `${d}/${m}`;
}
