// Texto dos arquivos .env de um cliente (bot da loja e, com dois bots, a Nyx), montado linha por linha a
// partir dos dados do cadastro e das chaves que a central compartilha. Separado do npm run cliente para o
// teste conferir que o arquivo gerado passa na validação do env.ts.

export interface ClientEnvInput {
  id: string;
  name: string;
  token: string;
  app: string;
  guild: string;
  databaseUrl: string;
  /** "loja", "seguranca" ou os dois (um bot só faz tudo). */
  modules: string[];
  pix?: { key?: string; name?: string; city?: string } | null;
  /** Linhas KEY=valor copiadas do .env da central (SECRET_KEY, PUBLIC_URL...). */
  shared: string[];
}

/** Licença e central: o bot de cliente nunca é a central e sempre cobra licença. */
function tenantLines(id: string, shared: string[]): string[] {
  return [`TENANT_ID=${id}`, "LICENSE_ENFORCED=true", ...shared];
}

/** .env do bot principal do cliente (com dois bots, este é o Kex). */
export function clientBotEnv(input: ClientEnvInput & { separateNyx: boolean }): string {
  return [
    `# Cliente: ${input.name} (criado por npm run cliente -- novo)`,
    "NODE_ENV=production",
    "LOG_LEVEL=info",
    `DISCORD_TOKEN=${input.token}`,
    `DISCORD_CLIENT_ID=${input.app}`,
    `DISCORD_GUILD_ID=${input.guild}`,
    `DATABASE_URL=${input.databaseUrl}`,
    `MODULES=${input.separateNyx ? "loja" : input.modules.join(",")}`,
    ...(input.pix?.key ? [`PIX_KEY=${input.pix.key}`, `PIX_MERCHANT_NAME=${input.pix.name}`, `PIX_MERCHANT_CITY=${input.pix.city}`] : []),
    "BACKUP_ENABLED=true",
    `BACKUP_DIR=storage/backups/${input.id}`,
    "BACKUP_KEEP=14",
    ...tenantLines(input.id, input.shared),
    "",
  ].join("\n");
}

/** .env da Nyx do cliente, quando ele tem os dois bots. */
export function clientNyxEnv(input: Omit<ClientEnvInput, "modules" | "pix">): string {
  return [
    `# Cliente: ${input.name} · bot de segurança (Nyx)`,
    "NODE_ENV=production",
    "LOG_LEVEL=info",
    `DISCORD_TOKEN=${input.token}`,
    `DISCORD_CLIENT_ID=${input.app}`,
    `DISCORD_GUILD_ID=${input.guild}`,
    `DATABASE_URL=${input.databaseUrl}`,
    "MODULES=seguranca",
    "# O backup do banco do cliente fica por conta do bot da loja.",
    "BACKUP_ENABLED=false",
    ...tenantLines(input.id, input.shared),
    "",
  ].join("\n");
}
