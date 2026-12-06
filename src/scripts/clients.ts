// Gerenciador de clientes (modo "vários clientes"): npm run cliente -- <ação> [opções]
//
// Cada cliente tem os próprios bots do Discord, o próprio PIX e os próprios dados
// (um schema separado no mesmo PostgreSQL). Tudo roda no mesmo servidor pelo PM2.
// Com loja + segurança, o cliente pode ter dois bots (Kex e Nyx): passe também
// --nyx-app. Sem ele, um bot só faz as duas coisas.
// Os tokens são pedidos na hora, sem aparecer na tela (assim não ficam no histórico do terminal).
//
//   novo        cria um cliente:  --id loja-do-joao --app ... --servidor ...
//                                 [--modulos loja,seguranca] [--nyx-app ...]
//                                 [--pix-chave ... --pix-nome "..." --pix-cidade "..."]  (opcional: o cliente
//                                 também configura a chave sozinho em /config pagamentos)
//                                 [--nome "Loja do João"] [--contato "@joao"] [--mensalidade 49,90] [--vencimento 10]
//                                 [--dono ID_DO_DISCORD] [--teste 7] [--sem-comandos]
//   licenca     --id ... [--dono ID_DO_DISCORD] [--teste 7]  quem comprou (o plano pago dele vira a licença)
//                                 e dias de teste grátis a partir de hoje
//   token       troca o token de um bot depois do Reset Token: --id loja-do-joao [--nyx]
//                                 ou --principal [--nyx] para o Kex e a Nyx do próprio Kernyx
//   lista       mostra os clientes, mensalidades e vencimentos (e avisa removidos há mais de 90 dias)
//   atualizar   depois de atualizar o código: banco e comandos de todos os clientes ativos
//   backup      --id ... faz um backup do banco do cliente agora (com a cópia no canal de backups) · --todos para todos os ativos
//   pausar      --id ...  (ex.: não pagou) · retomar --id ...
//   remover     --id ...  arquiva a configuração (os dados no banco são mantidos)
import { execSync } from "node:child_process";
import { createInterface } from "node:readline";
import { chmodSync, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import dotenv from "dotenv";
import { clientBotEnv, clientNyxEnv } from "./client-env.js";

const ROOT = process.cwd();
const CLIENTS_DIR = join(ROOT, "clients");
const ID_PATTERN = /^[a-z0-9][a-z0-9-]{1,28}[a-z0-9]$/;
/** "kernyx" faria o bot do cliente virar a central; "loja-propria" é o nome usado sem TENANT_ID. */
const RESERVED_IDS = new Set(["kernyx", "loja-propria"]);
const SNOWFLAKE = /^\d{17,20}$/;

interface ClientInfo {
  id: string;
  nome: string;
  contato: string | null;
  modulos: string[];
  /** Mensalidade em centavos. */
  mensalidade: number | null;
  /** Dia do mês do vencimento. */
  vencimento: number | null;
  ativo: boolean;
  criadoEm: string;
  /** Discord ID de quem comprou: os planos pagos por ele na loja do Kernyx viram a licença. */
  dono?: string | null;
  /** Teste grátis até esta data (ISO). */
  testeAte?: string | null;
}

// ---------------------------------------------------------------------
// Utilidades
// ---------------------------------------------------------------------

function fail(message: string): never {
  console.error(`❌ ${message}`);
  process.exit(1);
}

function parseArgs(argv: string[]): { action: string; options: Map<string, string | true> } {
  const [action = "ajuda", ...rest] = argv;
  const options = new Map<string, string | true>();
  for (let i = 0; i < rest.length; i++) {
    const key = rest[i]!;
    if (!key.startsWith("--")) fail(`Opção inesperada: ${key}`);
    const next = rest[i + 1];
    if (next === undefined || next.startsWith("--")) options.set(key.slice(2), true);
    else {
      options.set(key.slice(2), next);
      i++;
    }
  }
  return { action, options };
}

function option(options: Map<string, string | true>, name: string, required = false): string | undefined {
  const value = options.get(name);
  if (value === true) fail(`A opção --${name} precisa de um valor.`);
  if (required && !value) fail(`Falta a opção --${name}.`);
  return value?.trim() || undefined;
}

/** Pergunta um segredo (token) sem mostrar o que é digitado ou colado. */
function askSecret(question: string): Promise<string> {
  return new Promise((resolve) => {
    const rl = createInterface({ input: process.stdin, output: process.stdout, terminal: process.stdin.isTTY === true });
    let asked = false;
    const writer = rl as unknown as { _writeToOutput: (text: string) => void };
    writer._writeToOutput = (text: string) => {
      if (!asked) {
        process.stdout.write(text);
        asked = true;
      }
    };
    rl.question(question, (answer) => {
      rl.close();
      process.stdout.write("\n");
      resolve(answer.trim());
    });
  });
}

const TOKEN_PATTERN = /^[\w-]{20,}\.[\w-]{4,}\.[\w-]{20,}$/;

/** Token do bot: pela opção (desaconselhado: fica no histórico) ou digitado sem aparecer. */
async function readToken(options: Map<string, string | true>, name: string, label: string): Promise<string> {
  const given = option(options, name);
  if (given) console.warn(`⚠️ Dica: sem --${name}, o token é pedido sem aparecer na tela e não fica no histórico do terminal.`);
  const token = given ?? (await askSecret(`🔑 Cole o token do ${label} (Developer Portal → Bot → Reset Token) e aperte Enter: `));
  if (!TOKEN_PATTERN.test(token)) fail(`Isso não parece um token de bot do ${label}. Copie de novo em Developer Portal → Bot → Reset Token.`);
  return token;
}

function clientDir(id: string): string {
  return join(CLIENTS_DIR, id);
}

function readInfo(id: string): ClientInfo {
  const file = join(clientDir(id), "cliente.json");
  if (!existsSync(file)) fail(`Cliente "${id}" não encontrado.`);
  return JSON.parse(readFileSync(file, "utf8")) as ClientInfo;
}

function writeInfo(info: ClientInfo): void {
  writeFileSync(join(clientDir(info.id), "cliente.json"), `${JSON.stringify(info, null, 2)}\n`, "utf8");
}

function listIds(): string[] {
  if (!existsSync(CLIENTS_DIR)) return [];
  return readdirSync(CLIENTS_DIR).filter((id) => !id.startsWith("_") && existsSync(join(clientDir(id), "cliente.json")));
}

function brl(cents: number): string {
  return (cents / 100).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
}

/** Endereço do banco da sua loja (.env da raiz), usado como base para os clientes. */
function baseDatabaseUrl(): string {
  const file = join(ROOT, ".env");
  if (!existsSync(file)) fail("Não achei o .env da raiz (com DATABASE_URL), que serve de base para os clientes.");
  const url = dotenv.parse(readFileSync(file)).DATABASE_URL;
  if (!url) fail("O .env da raiz não tem DATABASE_URL.");
  return url;
}

function clientDatabaseUrl(id: string): string {
  const url = new URL(baseDatabaseUrl());
  url.searchParams.set("schema", `cliente_${id.replace(/-/g, "_")}`);
  return url.toString();
}

/**
 * Configurações da central (.env da raiz) que todo bot de cliente precisa: a chave que protege os acessos
 * do Mercado Pago (e os backups), o endereço do site, o aplicativo do Kernyx no Mercado Pago e o canal
 * que guarda as cópias dos backups. Só as que existirem.
 */
const SHARED_KEYS = ["SECRET_KEY", "PUBLIC_URL", "MP_CLIENT_ID", "MP_CLIENT_SECRET", "BACKUP_WEBHOOK_URL"] as const;

function sharedSettings(): string[] {
  const file = join(ROOT, ".env");
  const root = existsSync(file) ? dotenv.parse(readFileSync(file)) : {};
  return SHARED_KEYS.filter((key) => root[key]).map((key) => `${key}=${root[key]}`);
}

/** Linhas de licença e central para o .env de um bot de cliente. */
function tenantSettings(id: string): string[] {
  return [`TENANT_ID=${id}`, "LICENSE_ENFORCED=true", ...sharedSettings()];
}

/** Atualiza (ou acrescenta) linhas KEY=valor num .env existente, sem mexer no resto. */
function upsertEnvLines(file: string, lines: string[]): void {
  let content = readFileSync(file, "utf8");
  for (const line of lines) {
    const key = line.slice(0, line.indexOf("="));
    const pattern = new RegExp(`^${key}=.*$`, "m");
    content = pattern.test(content) ? content.replace(pattern, () => line) : `${content.replace(/\n*$/, "\n")}${line}\n`;
  }
  writeFileSync(file, content, { encoding: "utf8", mode: 0o600 });
  // O mode acima só vale para arquivo novo: os .env que já existiam também ficam só para o dono.
  chmodSync(file, 0o600);
}

function parseTrialDays(options: Map<string, string | true>): string | null | undefined {
  const text = option(options, "teste");
  if (text === undefined) return undefined;
  const days = Number(text);
  if (!Number.isInteger(days) || days < 0 || days > 90) fail("--teste deve ser um número de dias de 0 a 90 (0 tira o teste).");
  return days === 0 ? null : new Date(Date.now() + days * 86_400_000).toISOString();
}

function parseOwner(options: Map<string, string | true>): string | undefined {
  const owner = option(options, "dono");
  if (owner !== undefined && !SNOWFLAKE.test(owner)) fail("--dono deve ser o ID do Discord de quem comprou (só números).");
  return owner;
}

/** Arquivos de configuração dos bots do cliente: .env (sempre) e .env.nyx (se tiver a Nyx separada). */
function clientEnvFiles(id: string): string[] {
  return [".env", ".env.nyx"].map((name) => join(clientDir(id), name)).filter((file) => existsSync(file));
}

/** Roda um comando com as variáveis de um bot do cliente (sem herdar o .env da raiz). */
function runForClient(command: string, id: string, envFile = join(clientDir(id), ".env")): void {
  execSync(command, {
    stdio: "inherit",
    env: { ...process.env, ENV_FILE: envFile, DATABASE_URL: clientDatabaseUrl(id) },
  });
}

/** Registra os comandos de cada bot do cliente (Kex e Nyx). */
function deployCommandsForClient(id: string): void {
  for (const envFile of clientEnvFiles(id)) runForClient("npx tsx src/scripts/deploy-commands.ts", id, envFile);
}

const INVITE_PERMISSIONS = { loja: "268692496", seguranca: "1100317060246" };
function inviteUrl(app: string, permissions: string): string {
  return `https://discord.com/oauth2/authorize?client_id=${app}&scope=bot+applications.commands&permissions=${permissions}`;
}

async function discordGet<T>(path: string, token: string): Promise<T> {
  const response = await fetch(`https://discord.com/api/v10${path}`, { headers: { Authorization: `Bot ${token}` } });
  if (response.status === 401) fail("O token do bot é inválido. Gere outro em Developer Portal → Bot → Reset Token.");
  if (!response.ok) fail(`O Discord respondeu ${response.status} ao conferir o bot.`);
  return (await response.json()) as T;
}

// ---------------------------------------------------------------------
// Ações
// ---------------------------------------------------------------------

async function createClient(options: Map<string, string | true>): Promise<void> {
  const id = option(options, "id", true)!.toLowerCase();
  if (!ID_PATTERN.test(id)) fail("--id deve ter de 3 a 30 letras minúsculas, números ou hífen (ex.: loja-do-joao).");
  if (RESERVED_IDS.has(id)) fail(`"${id}" é um nome reservado do Kernyx. Escolha outro (ex.: loja-do-joao).`);
  if (existsSync(clientDir(id))) fail(`Já existe um cliente "${id}".`);

  const app = option(options, "app", true)!;
  const guild = option(options, "servidor", true)!;
  if (!SNOWFLAKE.test(app)) fail("--app deve ser o Application ID (só números).");
  if (!SNOWFLAKE.test(guild)) fail("--servidor deve ser o ID do servidor (só números).");

  const modules = (option(options, "modulos") ?? "loja,seguranca").split(",").map((m) => m.trim().toLowerCase());
  if (modules.length === 0 || modules.some((m) => m !== "loja" && m !== "seguranca")) {
    fail("--modulos aceita: loja, seguranca (separados por vírgula).");
  }
  const nyxApp = option(options, "nyx-app");
  if (options.has("nyx-token") && !nyxApp) fail("Para a Nyx separada, informe também --nyx-app.");
  if (nyxApp && !SNOWFLAKE.test(nyxApp)) fail("--nyx-app deve ser o Application ID da Nyx (só números).");
  // Dois bots: o principal fica só com a loja e a Nyx com a segurança.
  const separate = Boolean(nyxApp);
  if (separate && !(modules.includes("loja") && modules.includes("seguranca"))) {
    fail("A Nyx separada só faz sentido com --modulos loja,seguranca.");
  }
  const pix = { key: option(options, "pix-chave"), name: option(options, "pix-nome"), city: option(options, "pix-cidade") };
  if ((pix.key || pix.name || pix.city) && !(pix.key && pix.name && pix.city)) {
    fail("Para já deixar o PIX pronto, informe --pix-chave, --pix-nome e --pix-cidade juntos (ou nenhum: o cliente configura em /config pagamentos).");
  }

  const priceText = option(options, "mensalidade");
  const price = priceText ? Math.round(Number(priceText.replace(/\./g, "").replace(",", ".")) * 100) : null;
  if (price !== null && (!Number.isFinite(price) || price < 0)) fail("--mensalidade inválida (ex.: 49,90).");
  const owner = parseOwner(options);
  const trialUntil = parseTrialDays(options);
  const dueText = option(options, "vencimento");
  const due = dueText ? Number(dueText) : null;
  if (due !== null && (!Number.isInteger(due) || due < 1 || due > 28)) fail("--vencimento deve ser um dia de 1 a 28.");

  const token = await readToken(options, "token", separate || modules.includes("loja") ? "Kex" : "bot");
  const nyxToken = separate ? await readToken(options, "nyx-token", "Nyx") : undefined;

  console.log(`⏳ Conferindo o bot do cliente no Discord...`);
  const me = await discordGet<{ id: string; username: string }>("/users/@me", token);
  if (me.id !== app) console.warn(`⚠️ O token é do bot ${me.id}, mas --app é ${app}. Confira se não trocou os dados.`);
  const guilds = await discordGet<{ id: string; name: string }[]>("/users/@me/guilds", token);
  const inGuild = guilds.find((g) => g.id === guild);
  const mainPermissions = modules.includes("loja") ? INVITE_PERMISSIONS.loja : INVITE_PERMISSIONS.seguranca;
  console.log(
    inGuild
      ? `✅ Bot ${me.username} está no servidor "${inGuild.name}".`
      : `⚠️ O bot ainda não está no servidor. Convite:\n   ${inviteUrl(app, mainPermissions)}`,
  );
  let nyxInGuild = true;
  if (separate) {
    const nyxMe = await discordGet<{ id: string; username: string }>("/users/@me", nyxToken!);
    if (nyxMe.id !== nyxApp) console.warn(`⚠️ O token da Nyx é do bot ${nyxMe.id}, mas --nyx-app é ${nyxApp}.`);
    const nyxGuilds = await discordGet<{ id: string }[]>("/users/@me/guilds", nyxToken!);
    nyxInGuild = nyxGuilds.some((g) => g.id === guild);
    console.log(
      nyxInGuild
        ? `✅ Bot ${nyxMe.username} (segurança) está no servidor.`
        : `⚠️ A Nyx ainda não está no servidor. Convite:\n   ${inviteUrl(nyxApp!, INVITE_PERMISSIONS.seguranca)}`,
    );
  }

  mkdirSync(clientDir(id), { recursive: true });
  const name = option(options, "nome") ?? id;
  const base = { id, name, guild, databaseUrl: clientDatabaseUrl(id), shared: sharedSettings() };
  const env = clientBotEnv({ ...base, token, app, modules, pix: pix.key ? pix : null, separateNyx: separate });
  writeFileSync(join(clientDir(id), ".env"), env, { encoding: "utf8", mode: 0o600 });
  if (separate) {
    const nyxEnv = clientNyxEnv({ ...base, token: nyxToken!, app: nyxApp! });
    writeFileSync(join(clientDir(id), ".env.nyx"), nyxEnv, { encoding: "utf8", mode: 0o600 });
  }
  writeInfo({
    id,
    nome: option(options, "nome") ?? id,
    contato: option(options, "contato") ?? null,
    modulos: modules,
    mensalidade: price,
    vencimento: due,
    ativo: true,
    criadoEm: new Date().toISOString(),
    dono: owner ?? null,
    testeAte: trialUntil ?? null,
  });
  if (!owner) {
    console.warn("⚠️ Sem --dono, o plano pago não vira licença. Depois rode: npm run cliente -- licenca --id " + id + " --dono ID");
  }

  console.log("⏳ Criando as tabelas do cliente...");
  runForClient("npx prisma migrate deploy", id);

  if (options.has("sem-comandos") || !inGuild || !nyxInGuild) {
    console.log("⏭️ Os comandos aparecem sozinhos quando o bot entrar no servidor do cliente (com o PM2 ligado).");
  } else {
    console.log("⏳ Registrando os comandos no servidor do cliente...");
    deployCommandsForClient(id);
  }

  console.log(
    `\n✅ Cliente "${id}" criado.\n` +
      "Próximos passos:\n" +
      "  1. npm run build (se o código mudou)\n" +
      "  2. pm2 reload ecosystem.config.cjs   (ou pm2 start ecosystem.config.cjs na primeira vez)\n" +
      "  3. Mande os convites ao cliente. Quando o bot entrar, o dono do servidor recebe os primeiros passos no privado\n" +
      "     (e /ajuda mostra de novo, com o que já ficou pronto).",
  );
}

/** A política de privacidade promete apagar os dados de quem cancelou em até 90 dias. */
const DATA_RETENTION_DAYS = 90;

/**
 * Clientes removidos há mais de 90 dias (pastas clients/_removidos/<id>-AAAA-MM-DD): mostra o comando
 * para apagar os dados do banco. Não apaga nada sozinho.
 */
function warnExpiredRemovedClients(today = new Date()): void {
  const dir = join(CLIENTS_DIR, "_removidos");
  if (!existsSync(dir)) return;
  const due = readdirSync(dir)
    .map((name) => /^(.+)-(\d{4}-\d{2}-\d{2})$/.exec(name))
    .filter((m): m is RegExpExecArray => m !== null)
    .map(([folder, id, date]) => ({ folder: folder!, id: id!, days: Math.floor((today.getTime() - new Date(`${date}T00:00:00`).getTime()) / 86_400_000) }))
    .filter((c) => c.days >= DATA_RETENTION_DAYS);
  if (due.length === 0) return;
  console.warn(`\n⚠️ ${due.length} cliente(s) removido(s) há mais de ${DATA_RETENTION_DAYS} dias. A política de privacidade promete apagar os dados:`);
  for (const c of due) {
    console.warn(
      `   • ${c.id} (removido há ${c.days} dias): faça um backup se precisar e rode no psql\n` +
        `       DROP SCHEMA cliente_${c.id.replace(/-/g, "_")} CASCADE;\n` +
        `     depois apague a pasta clients/_removidos/${c.folder}`,
    );
  }
}

function listClients(): void {
  const clients = listIds().map(readInfo);
  warnExpiredRemovedClients();
  if (clients.length === 0) {
    console.log("Nenhum cliente ainda. Crie com: npm run cliente -- novo --id ... (veja npm run cliente -- ajuda)");
    return;
  }
  const today = new Date();
  const nextDue = (day: number | null) => {
    if (!day) return "—";
    const due = new Date(today.getFullYear(), today.getMonth(), day);
    if (due < new Date(today.getFullYear(), today.getMonth(), today.getDate())) due.setMonth(due.getMonth() + 1);
    const days = Math.round((due.getTime() - new Date(today.getFullYear(), today.getMonth(), today.getDate()).getTime()) / 86_400_000);
    return `${due.toLocaleDateString("pt-BR")} (${days === 0 ? "hoje" : `em ${days} dia(s)`})`;
  };
  console.table(
    clients.map((c) => ({
      id: c.id,
      nome: c.nome,
      status: c.ativo ? "ativo" : "pausado",
      módulos: c.modulos.join("+"),
      mensalidade: c.mensalidade === null ? "—" : brl(c.mensalidade),
      "próximo vencimento": nextDue(c.vencimento),
      dono: c.dono ?? "—",
      teste: c.testeAte && new Date(c.testeAte) > today ? `até ${new Date(c.testeAte).toLocaleDateString("pt-BR")}` : "—",
      contato: c.contato ?? "—",
    })),
  );
  const active = clients.filter((c) => c.ativo);
  const monthly = active.reduce((sum, c) => sum + (c.mensalidade ?? 0), 0);
  console.log(`👥 ${active.length} ativo(s) de ${clients.length} · 💰 receita mensal: ${brl(monthly)}`);
}

function updateClients(): void {
  const active = listIds().map(readInfo).filter((c) => c.ativo);
  if (active.length === 0) {
    console.log("Nenhum cliente ativo.");
    return;
  }
  // Um cliente com problema não impede a atualização dos outros.
  const failed: string[] = [];
  for (const client of active) {
    try {
      for (const file of clientEnvFiles(client.id)) upsertEnvLines(file, tenantSettings(client.id));
      console.log(`\n⏳ ${client.id}: banco de dados e comandos...`);
      runForClient("npx prisma migrate deploy", client.id);
      deployCommandsForClient(client.id);
    } catch {
      failed.push(client.id);
    }
  }
  if (failed.length > 0) {
    console.error(`\n⚠️ Não atualizei: ${failed.join(", ")} (veja a mensagem acima de cada um). Os outros foram atualizados.`);
    process.exitCode = 1;
    return;
  }
  console.log("\n✅ Clientes atualizados. Agora: npm run build e pm2 reload ecosystem.config.cjs");
}

function setActive(options: Map<string, string | true>, active: boolean): void {
  const info = readInfo(option(options, "id", true)!);
  info.ativo = active;
  writeInfo(info);
  console.log(
    active
      ? `▶️ ${info.id} reativado. Rode: pm2 reload ecosystem.config.cjs`
      : `⏸️ ${info.id} pausado. Rode: pm2 delete loja-${info.id}${pm2Nyx(info.id)}   (os dados ficam guardados)`,
  );
}

function setLicense(options: Map<string, string | true>): void {
  const info = readInfo(option(options, "id", true)!);
  const owner = parseOwner(options);
  const trialUntil = parseTrialDays(options);
  if (owner === undefined && trialUntil === undefined) fail("Informe --dono e/ou --teste.");
  if (owner !== undefined) info.dono = owner;
  if (trialUntil !== undefined) info.testeAte = trialUntil;
  writeInfo(info);
  console.log(
    `🔑 ${info.id}: dono ${info.dono ? info.dono : "não definido"}` +
      `${info.testeAte ? ` · teste grátis até ${new Date(info.testeAte).toLocaleDateString("pt-BR")}` : ""}.\n` +
      "A central do Kernyx atualiza a licença em até 5 minutos (ou na hora, com /config clientes).",
  );
}

/** " nyx-<id>" quando o cliente tem a Nyx separada (para os comandos do PM2). */
function pm2Nyx(id: string): string {
  return existsSync(join(clientDir(id), ".env.nyx")) ? ` nyx-${id}` : "";
}

function removeClient(options: Map<string, string | true>): void {
  const id = option(options, "id", true)!;
  readInfo(id);
  const nyx = pm2Nyx(id);
  const archive = join(CLIENTS_DIR, "_removidos");
  mkdirSync(archive, { recursive: true });
  const target = join(archive, `${id}-${new Date().toISOString().slice(0, 10)}`);
  renameSync(clientDir(id), target);
  console.log(
    `🗃️ Configuração de "${id}" arquivada em ${target}.\n` +
      `Rode: pm2 delete loja-${id}${nyx}\n` +
      `Os dados continuam no banco (schema cliente_${id.replace(/-/g, "_")}). Para apagar de vez, use no psql:\n` +
      `   DROP SCHEMA cliente_${id.replace(/-/g, "_")} CASCADE;`,
  );
}

/** Troca o token de um bot (depois do Reset Token no Developer Portal). */
async function replaceToken(options: Map<string, string | true>): Promise<void> {
  const nyx = options.has("nyx");
  const name = nyx ? ".env.nyx" : ".env";
  let file: string;
  let pm2: string;
  if (options.has("principal")) {
    file = join(ROOT, name);
    pm2 = nyx ? "nyx" : "loja-bot";
  } else {
    const id = option(options, "id", true)!.toLowerCase();
    readInfo(id);
    file = join(clientDir(id), name);
    pm2 = nyx ? `nyx-${id}` : `loja-${id}`;
  }
  if (!existsSync(file)) fail(`Não achei ${file}.`);
  const appId = dotenv.parse(readFileSync(file)).DISCORD_CLIENT_ID;
  const token = await readToken(options, "token", nyx ? "Nyx" : "Kex");
  const me = await discordGet<{ id: string; username: string }>("/users/@me", token);
  if (appId && me.id !== appId) fail(`Esse token é do bot ${me.username} (${me.id}), mas este arquivo é do bot ${appId}. Nada foi alterado.`);
  upsertEnvLines(file, [`DISCORD_TOKEN=${token}`]);
  console.log(`✅ Token do ${me.username} trocado em ${file}.\nAgora rode: pm2 restart ${pm2} (no computador: feche e abra o bot de novo).`);
}

/** Backup na hora do banco de um cliente (ou de todos os ativos), com a configuração dele (pasta e cópia no Discord). */
function backupClients(options: Map<string, string | true>): void {
  const ids = options.has("todos") ? listIds().map(readInfo).filter((c) => c.ativo).map((c) => c.id) : [readInfo(option(options, "id", true)!).id];
  if (ids.length === 0) {
    console.log("Nenhum cliente ativo.");
    return;
  }
  // Um cliente com problema não impede o backup dos outros.
  const failed: string[] = [];
  for (const id of ids) {
    console.log(`\n💾 ${id}:`);
    try {
      runForClient("npx tsx src/scripts/backup.ts", id);
    } catch {
      failed.push(id);
    }
  }
  if (failed.length > 0) {
    console.error(`\n⚠️ Problema no backup de: ${failed.join(", ")} (veja a mensagem acima de cada um).`);
    process.exitCode = 1;
  }
}

const { action, options } = parseArgs(process.argv.slice(2));
switch (action) {
  case "novo":
    await createClient(options);
    break;
  case "lista":
    listClients();
    break;
  case "token":
    await replaceToken(options);
    break;
  case "licenca":
    setLicense(options);
    break;
  case "atualizar":
    updateClients();
    break;
  case "backup":
    backupClients(options);
    break;
  case "pausar":
    setActive(options, false);
    break;
  case "retomar":
    setActive(options, true);
    break;
  case "remover":
    removeClient(options);
    break;
  default: {
    // A ajuda é o comentário do topo deste arquivo.
    const lines = readFileSync(new URL(import.meta.url), "utf8").split("\n");
    console.log(lines.slice(0, lines.findIndex((l) => l.startsWith("import"))).join("\n").replace(/^\/\/ ?/gm, ""));
  }
}
