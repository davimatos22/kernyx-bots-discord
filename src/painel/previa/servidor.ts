// Servidor da prévia: prepara os schemas de teste, preenche os dados de exemplo e liga o painel de verdade
// (as mesmas rotas e telas) com uma entrada de mentira: em vez do Discord, uma página para escolher quem ser.
import { execSync } from "node:child_process";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createPrismaClient, prisma } from "../../database/client.js";
import { escapeHtml } from "../html.js";
import { setClientsDir } from "../../modules/tenants/tenant-registry.js";
import type { AccessResolver } from "../access.js";
import type { DiscordOAuth } from "../auth/oauth.js";
import type { GuildDirectory } from "../guild-directory.js";
import { createPainelServer } from "../server.js";
import { PEOPLE, seedPreview } from "./dados.js";
import { previewDatabaseUrl } from "./guarda.js";

const PORT = Number(process.env.PREVIA_PORT ?? 8099);
const BASE = `http://localhost:${PORT}`;
const base = process.env.PREVIA_DATABASE_BASE!;

const STORES = [
  { id: "lojadojoao", key: "joao", nome: "Loja do João", modulos: ["loja", "seguranca"], dono: "300000000000000301" },
  { id: "lojanova", key: "vazia", nome: "Loja Nova", modulos: ["loja"], dono: "300000000000000302" },
  { id: "lojavencida", key: "vencida", nome: "Loja Vencida", modulos: ["loja"], dono: "300000000000000303" },
] as const;

function migrate(url: string): void {
  execSync("npx prisma migrate deploy", { stdio: "ignore", env: { ...process.env, DATABASE_URL: url } });
}

console.log("⏳ Preparando os schemas de teste da prévia...");
migrate(previewDatabaseUrl(base));
const clientsDir = mkdtempSync(join(tmpdir(), "kernyx-previa-"));
const dbs: Record<string, ReturnType<typeof createPrismaClient>> = {};
for (const store of STORES) {
  const url = previewDatabaseUrl(base, store.key);
  migrate(url);
  mkdirSync(join(clientsDir, store.id));
  writeFileSync(
    join(clientsDir, store.id, "cliente.json"),
    JSON.stringify({ id: store.id, nome: store.nome, modulos: store.modulos, ativo: true, dono: store.dono }),
  );
  writeFileSync(join(clientsDir, store.id, ".env"), `DATABASE_URL=${url}\nDISCORD_TOKEN=${"p".repeat(70)}\nDISCORD_GUILD_ID=100000000000000999\nTENANT_ID=${store.id}\n`);
  dbs[store.key] = createPrismaClient(url, { max: 2 });
}
setClientsDir(clientsDir);
console.log("⏳ Preenchendo os dados de exemplo...");
await seedPreview({ central: prisma, joao: dbs.joao!, vazia: dbs.vazia!, vencida: dbs.vencida! });

// Comandos de exemplo (acompanhamento): esperando, feito e com erro.
const now = Date.now();
const commands = {
  esperando: await dbs.joao!.dashboardCommand.create({
    data: { type: "order.approve", payload: {}, requestedBy: PEOPLE.admin.id, requestKey: "previa-1", expiresAt: new Date(now + 15 * 60_000) },
  }),
  feito: await dbs.joao!.dashboardCommand.create({
    data: {
      type: "product.announce",
      payload: {},
      requestedBy: PEOPLE.admin.id,
      requestKey: "previa-2",
      status: "DONE",
      message: "Anúncio publicado. Ele se atualiza sozinho quando o preço, a foto ou o estoque mudarem.",
      result: { link: { href: "https://discord.com/channels/1/2/3", label: "Ver o anúncio no Discord" } },
      expiresAt: new Date(now + 15 * 60_000),
      startedAt: new Date(now - 60_000),
      finishedAt: new Date(now - 55_000),
    },
  }),
  erro: await dbs.joao!.dashboardCommand.create({
    data: {
      type: "stock.count",
      payload: {},
      requestedBy: PEOPLE.admin.id,
      requestKey: "previa-3",
      status: "FAILED",
      message: "Algo deu errado. Confira antes de tentar de novo e, se continuar, informe o código ERR-7K2Q9 ao suporte do Kernyx.",
      errorCode: "ERR-7K2Q9",
      expiresAt: new Date(now + 15 * 60_000),
      finishedAt: new Date(now - 30_000),
    },
  }),
};

const access: AccessResolver = {
  async levelFor(userId, store) {
    if (userId === PEOPLE.admin.id) return "admin";
    if (userId === PEOPLE.staff.id) return "staff";
    if (userId === PEOPLE.operator.id) return store.id === "kernyx" || store.id === "lojadojoao" ? "admin" : null;
    return null;
  },
};

const directory: GuildDirectory = {
  lookup: async () => ({
    roles: [
      { id: "500000000000000001", name: "VIP Ouro", managed: false, position: 6 },
      { id: "500000000000000002", name: "Suporte", managed: false, position: 5 },
      { id: "500000000000000003", name: "Cliente", managed: false, position: 4 },
      { id: "500000000000000004", name: "Membro verificado", managed: false, position: 3 },
    ],
    channels: [
      { id: "600000000000000001", name: "Loja", kind: "category", parent: null },
      { id: "600000000000000002", name: "loja", kind: "text", parent: "Loja" },
      { id: "600000000000000003", name: "avaliacoes", kind: "text", parent: "Loja" },
      { id: "600000000000000004", name: "Atendimento", kind: "category", parent: null },
      { id: "600000000000000005", name: "logs-loja", kind: "text", parent: "Equipe" },
      { id: "600000000000000006", name: "Carrinhos", kind: "category", parent: null },
      { id: "600000000000000007", name: "geral", kind: "text", parent: null },
    ],
  }),
};

const WHO = { admin: PEOPLE.admin, equipe: PEOPLE.staff, operador: PEOPLE.operator } as const;
const oauth: DiscordOAuth = {
  authorizeUrl: ({ state }) => `${BASE}/previa/entrar?state=${encodeURIComponent(state)}`,
  exchange: async ({ code }) => {
    const person = WHO[code as keyof typeof WHO] ?? PEOPLE.admin;
    return { id: person.id, username: person.username, avatar: null };
  },
};

const painel = createPainelServer({
  config: { url: BASE, secure: false, operators: [PEOPLE.operator.id] },
  oauth,
  access,
  directory,
  central: true,
});
const painelListener = painel.listeners("request")[0] as (req: IncomingMessage, res: ServerResponse) => void;

/** Telas para os prints, por quem vê (ids de verdade da prévia). */
async function screenMap(): Promise<Record<string, Record<string, string>>> {
  const joao = dbs.joao!;
  const waiting = await joao.order.findFirstOrThrow({ where: { status: "WAITING_PAYMENT" }, orderBy: { createdAt: "desc" } });
  const delivered = await joao.order.findFirstOrThrow({ where: { status: "DELIVERED" }, orderBy: { createdAt: "desc" } });
  const longProduct = await joao.product.findFirstOrThrow({ where: { name: { startsWith: "Pacote de boas-vindas" } } });
  const keyProduct = await joao.product.findFirstOrThrow({ where: { deliveryType: "KEY" } });
  const roleProduct = await joao.product.findFirstOrThrow({ where: { deliveryType: "ROLE", variantOfId: null } });
  const openTicket = await joao.ticket.findFirstOrThrow({ where: { status: "OPEN" }, orderBy: { number: "asc" } });
  const closedTicket = await joao.ticket.findFirstOrThrow({ where: { status: "CLOSED", transcript: { isNot: null } } });
  const customer = await joao.user.findFirstOrThrow({ where: { username: "marcos.dev" } });
  const longCustomer = await joao.user.findFirstOrThrow({ where: { username: { startsWith: "comprador_com" } } });
  const loja = "/loja/lojadojoao";
  const admin: Record<string, string> = {
    "entrar": "/",
    "minhas-lojas": "/lojas",
    "visao-geral": loja,
    "visao-geral-30-dias": `${loja}?periodo=30d`,
    "pedidos": `${loja}/pedidos`,
    "pedidos-filtro-vazio": `${loja}/pedidos?codigo=NAOEXISTE`,
    "pedido-conferir-pagamento": `${loja}/pedido/${waiting.id}`,
    "pedido-entregue": `${loja}/pedido/${delivered.id}`,
    "produtos": `${loja}/produtos`,
    "produto-nome-longo": `${loja}/produto/${longProduct.id}`,
    "produto-cargo": `${loja}/produto/${roleProduct.id}`,
    "estoque-chaves": `${loja}/estoque/${keyProduct.id}`,
    "categorias": `${loja}/categorias`,
    "cupons": `${loja}/cupons`,
    "clientes": `${loja}/clientes`,
    "cliente": `${loja}/cliente/${customer.discordId}`,
    "cliente-nome-longo": `${loja}/cliente/${longCustomer.discordId}`,
    "avaliacoes": `${loja}/avaliacoes`,
    "tickets": `${loja}/tickets`,
    "ticket-aberto": `${loja}/ticket/${openTicket.id}`,
    "ticket-fechado-conversa": `${loja}/ticket/${closedTicket.id}`,
    "registro": `${loja}/registro`,
    "sorteios-e-copias": `${loja}/sorteios`,
    "seguranca": `${loja}/seguranca`,
    "configuracoes": `${loja}/configuracoes`,
    "comando-esperando": `${loja}/comando/${commands.esperando.id}`,
    "comando-feito": `${loja}/comando/${commands.feito.id}`,
    "comando-erro": `${loja}/comando/${commands.erro.id}`,
    "loja-vazia": "/loja/lojanova",
    "loja-vazia-produtos": "/loja/lojanova/produtos",
    "loja-vazia-pedidos": "/loja/lojanova/pedidos",
    "loja-vencida": "/loja/lojavencida",
    "loja-vencida-pedido": `/loja/lojavencida/pedidos`,
    "erro-404": "/loja/naoexiste",
  };
  const staff: Record<string, string> = {
    "minhas-lojas": "/lojas",
    "visao-geral": loja,
    "pedido-conferir-pagamento": `${loja}/pedido/${waiting.id}`,
    "produto": `${loja}/produto/${longProduct.id}`,
    "ticket-aberto": `${loja}/ticket/${openTicket.id}`,
    "erro-403-configuracoes": `${loja}/configuracoes`,
  };
  const operator: Record<string, string> = {
    "minhas-lojas": "/lojas",
    "central-lojas": "/central",
    "central-ficha": "/central/loja/lojadojoao",
    "central-ficha-vazia": "/central/loja/lojanova",
    "central-ativacoes": "/central/ativacoes",
    "central-saude": "/central/saude",
  };
  return { admin, equipe: staff, operador: operator };
}
const map = await screenMap();

function chooser(res: ServerResponse, state: string): void {
  const link = (code: string, label: string, detail: string) =>
    `<li><a data-quem="${code}" href="/entrar/retorno?code=${code}&amp;state=${encodeURIComponent(state)}"><strong>${escapeHtml(label)}</strong><span>${escapeHtml(detail)}</span></a></li>`;
  res.writeHead(200, { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" });
  res.end(`<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Prévia · quem é você?</title><link rel="icon" href="/static/icone.svg" type="image/svg+xml"><link rel="stylesheet" href="/static/app.css"></head>
<body class="bare"><main class="previa-quem"><h1>Prévia do painel</h1><p>Dados de exemplo, num banco de teste. Entrar como:</p><ul>
${link("admin", "Ana (administradora)", "admin de todas as lojas")}
${link("equipe", "Bia (equipe)", "suporte de todas as lojas")}
${link("operador", "Davi (operador)", "central do Kernyx e Loja do João")}
</ul></main></body></html>`);
}

const server = createServer((req, res) => {
  const url = new URL(req.url ?? "/", BASE);
  if (url.pathname === "/previa/entrar") return chooser(res, url.searchParams.get("state") ?? "");
  if (url.pathname === "/previa/mapa") {
    res.writeHead(200, { "content-type": "application/json; charset=utf-8" });
    return res.end(JSON.stringify(map));
  }
  painelListener(req, res);
});
server.listen(PORT, "127.0.0.1", () => console.log(`✅ Prévia do painel em ${BASE} (dados de exemplo; escolha quem ser ao entrar).`));

const shutdown = () => {
  server.close();
  void Promise.all([prisma.$disconnect(), ...Object.values(dbs).map((db) => db.$disconnect())]).finally(() => process.exit(0));
};
process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);
