// PM2: mantém os bots ligados em produção e reinicia se algum cair.
//  - "loja-bot": a sua loja, o Kex (arquivo .env da raiz), se existir;
//  - "nyx": o bot de segurança, a Nyx (arquivo .env.nyx da raiz), se existir;
//  - "loja-<id>": o bot de cada cliente ativo (clients/<id>/.env), criado com `npm run cliente -- novo`;
//  - "nyx-<id>": a Nyx do cliente, quando ele tem os dois bots (clients/<id>/.env.nyx);
//  - "kernyx-web": o site do Kernyx (conexão do Mercado Pago e avisos), quando o .env da raiz tem PUBLIC_URL;
//  - "kernyx-painel": o painel web (lojistas e operador), quando o .env da raiz tem PAINEL_URL e DISCORD_CLIENT_SECRET.
// Uso: npm run build && pm2 start ecosystem.config.cjs && pm2 save
// Depois de criar/pausar clientes: pm2 reload ecosystem.config.cjs (ou pm2 delete loja-<id>)
const fs = require("node:fs");
const path = require("node:path");

const base = {
  script: "dist/index.js",
  cwd: __dirname,
  node_args: "--enable-source-maps",
  max_memory_restart: "400M",
  // Desligamento seguro: para as rotinas e espera os cliques em andamento terminarem (até ~8 s).
  kill_timeout: 10000,
  // Caiu várias vezes seguidas? Espera mais a cada vez (até ~15 s), em vez de reiniciar sem parar.
  exp_backoff_restart_delay: 2000,
  time: true,
};

const apps = [];
if (fs.existsSync(path.join(__dirname, ".env"))) {
  apps.push({ ...base, name: "loja-bot", env: { NODE_ENV: "production" } });
}
if (fs.existsSync(path.join(__dirname, ".env.nyx"))) {
  apps.push({ ...base, name: "nyx", env: { NODE_ENV: "production", ENV_FILE: path.join(__dirname, ".env.nyx") } });
}
const rootEnv = fs.existsSync(path.join(__dirname, ".env")) ? fs.readFileSync(path.join(__dirname, ".env"), "utf8") : "";
if (/^PUBLIC_URL=\S+/m.test(rootEnv)) {
  apps.push({ ...base, name: "kernyx-web", script: "dist/web/index.js", max_memory_restart: "200M", env: { NODE_ENV: "production" } });
}
if (/^PAINEL_URL=\S+/m.test(rootEnv) && /^DISCORD_CLIENT_SECRET=\S+/m.test(rootEnv)) {
  apps.push({ ...base, name: "kernyx-painel", script: "dist/painel/index.js", max_memory_restart: "300M", env: { NODE_ENV: "production" } });
}

const clientsDir = path.join(__dirname, "clients");
if (fs.existsSync(clientsDir)) {
  for (const id of fs.readdirSync(clientsDir)) {
    const envFile = path.join(clientsDir, id, ".env");
    const infoFile = path.join(clientsDir, id, "cliente.json");
    if (id.startsWith("_") || !fs.existsSync(envFile)) continue;
    const info = fs.existsSync(infoFile) ? JSON.parse(fs.readFileSync(infoFile, "utf8")) : {};
    if (info.ativo === false) continue;
    apps.push({ ...base, name: `loja-${id}`, env: { NODE_ENV: "production", ENV_FILE: envFile } });
    const nyxFile = path.join(clientsDir, id, ".env.nyx");
    if (fs.existsSync(nyxFile)) apps.push({ ...base, name: `nyx-${id}`, env: { NODE_ENV: "production", ENV_FILE: nyxFile } });
  }
}

module.exports = { apps };
