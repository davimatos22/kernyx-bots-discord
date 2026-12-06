// Trava da prévia do painel: ela entra sem Discord (qualquer um escolhe quem ser), então nunca pode ligar em
// produção nem num endereço público, e só mexe em schemas de teste.

/** Motivo para recusar ligar a prévia (null = pode ligar). */
export function previewRefusal(env: { NODE_ENV?: string; PAINEL_URL?: string }): string | null {
  if (env.NODE_ENV === "production") return "A prévia do painel não liga com NODE_ENV=production.";
  if (env.PAINEL_URL?.trim().toLowerCase().startsWith("https://")) {
    return "A prévia do painel não liga com PAINEL_URL em https:// (endereço público). Ela é só para o computador.";
  }
  return null;
}

/** Endereço do banco apontando para um schema de teste da prévia (nunca o da loja). */
export function previewDatabaseUrl(databaseUrl: string, suffix = ""): string {
  const url = new URL(databaseUrl);
  url.searchParams.set("schema", `loja_test_previa${suffix ? `_${suffix}` : ""}`);
  return url.toString();
}
