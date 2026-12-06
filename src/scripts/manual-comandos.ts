// Usado pelo gerador do manual (npm run manual): imprime, em JSON, os comandos de barra de um bot
// exatamente como são registrados no Discord. Uso: tsx src/scripts/manual-comandos.ts loja|seguranca
// Roda num processo separado porque a lista de comandos depende de MODULES no momento em que é carregada.

const modulo = process.argv[2] === "seguranca" ? "seguranca" : "loja";
process.env.MODULES = modulo;
// O manual pode ser gerado sem um .env de verdade: valores neutros só para carregar as definições.
process.env.DISCORD_TOKEN ??= "x".repeat(70);
process.env.DISCORD_CLIENT_ID ??= "100000000000000000";
process.env.DISCORD_GUILD_ID ??= "100000000000000001";
process.env.DATABASE_URL ??= "postgresql://manual:manual@localhost:5432/manual";
process.env.LOG_LEVEL = "error";

const { commands } = await import("../discord/commands/index.js");
console.log(JSON.stringify(commands.map((c) => c.data.toJSON())));
process.exit(0);
