// Registro dos comandos de barra no servidor da loja. O bot faz isso sozinho: ao ligar (só
// quando a lista de comandos mudou) e ao entrar no servidor. `npm run commands:deploy` força na hora.
import { createHash } from "node:crypto";
import { Routes, type REST } from "discord.js";
import { env } from "../../config/env.js";
import { prisma } from "../../database/client.js";
import { commands } from "./index.js";

/** Linha de controle no banco (não é configuração da loja): commands:<id do bot>. */
const COMMANDS_PREFIX = "commands:";

export async function registerGuildCommands(rest: REST, options: { force?: boolean } = {}): Promise<{ names: string[]; changed: boolean }> {
  const body = commands.map((c) => c.data.toJSON());
  const names = body.map((c) => c.name);
  const hash = createHash("sha256").update(JSON.stringify([env.DISCORD_GUILD_ID, body])).digest("hex");
  const key = `${COMMANDS_PREFIX}${env.DISCORD_CLIENT_ID}`;
  if (!options.force) {
    const saved = await prisma.setting.findUnique({ where: { key } });
    if ((saved?.value as { hash?: unknown } | null)?.hash === hash) return { names, changed: false };
  }
  await rest.put(Routes.applicationGuildCommands(env.DISCORD_CLIENT_ID, env.DISCORD_GUILD_ID), { body });
  const value = { hash, at: new Date().toISOString() };
  await prisma.setting.upsert({ where: { key }, create: { key, value, updatedBy: "system" }, update: { value, updatedBy: "system" } });
  return { names, changed: true };
}
