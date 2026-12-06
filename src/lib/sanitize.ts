// Remove campos sensíveis de objetos antes de salvá-los em logs.

const SENSITIVE_KEY = /token|secret|password|authorization|apikey|deliverycontent|^content$|^key$|^keys$/i;
const MAX_DEPTH = 5;
const MAX_STRING = 1_000;

export function sanitizeForLog(value: unknown, depth = 0): unknown {
  if (value === null || value === undefined) return value;
  if (depth > MAX_DEPTH) return "[...]";
  if (typeof value === "string") return value.length > MAX_STRING ? `${value.slice(0, MAX_STRING)}…` : value;
  if (typeof value === "number" || typeof value === "boolean") return value;
  if (typeof value === "bigint") return value.toString();
  if (value instanceof Date) return value.toISOString();
  if (Array.isArray(value)) return value.slice(0, 50).map((v) => sanitizeForLog(v, depth + 1));
  if (typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [key, v] of Object.entries(value as Record<string, unknown>)) {
      out[key] = SENSITIVE_KEY.test(key) ? "[OCULTO]" : sanitizeForLog(v, depth + 1);
    }
    return out;
  }
  return String(value);
}
