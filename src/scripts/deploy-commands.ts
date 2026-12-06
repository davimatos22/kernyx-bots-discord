// Registra (ou atualiza) os comandos de barra no SEU servidor do Discord, na hora.
// O bot também faz isso sozinho ao ligar e ao entrar no servidor: use este comando se
// os comandos não aparecerem. npm run commands:deploy
import { REST } from "discord.js";
import { env } from "../config/env.js";
import { prisma } from "../database/client.js";
import { registerGuildCommands } from "../discord/commands/register.js";

async function deploy(): Promise<void> {
  const rest = new REST().setToken(env.DISCORD_TOKEN);
  console.log(`⏳ Registrando os comandos no servidor ${env.DISCORD_GUILD_ID}...`);
  const { names } = await registerGuildCommands(rest, { force: true });
  console.log(`✅ ${names.length} comandos registrados: ${names.map((name) => `/${name}`).join(", ")}`);
}

deploy()
  .then(async () => {
    await prisma.$disconnect();
    process.exit(0);
  })
  .catch((err: unknown) => {
    const message = err instanceof Error ? err.message : String(err);
    console.error("❌ Falha ao registrar os comandos:", message);
    console.error(
      "Confira DISCORD_TOKEN, DISCORD_CLIENT_ID e DISCORD_GUILD_ID no .env, e se o bot foi convidado com o escopo applications.commands.",
    );
    process.exit(1);
  });
