// Cadastro das lojas atendidas por este servidor (modo "vários clientes"):
//  - "kernyx": a loja do próprio Kernyx (o .env da raiz);
//  - um cliente por pasta em clients/<id> (cliente.json + .env), criado com `npm run cliente -- novo`.
// Só a central (site do Kernyx, licenças e o gerenciador de clientes) usa este cadastro. O bot de
// cada cliente nunca lê nada daqui: ele só enxerga o próprio banco.
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import dotenv from "dotenv";
import { env } from "../../config/env.js";
import { createPrismaClient, prisma } from "../../database/client.js";
import type { PrismaClient } from "../../generated/prisma/client.js";

const TENANT_ID_PATTERN = /^[a-z0-9][a-z0-9-]{1,28}[a-z0-9]$/;

export interface Tenant {
  id: string;
  name: string;
  /** Discord ID de quem comprou (dono das licenças). */
  ownerDiscordId: string | null;
  /** Módulos contratados: loja (Kex), seguranca (Nyx). */
  modules: string[];
  active: boolean;
  /** Teste grátis até esta data. */
  trialUntil: Date | null;
  databaseUrl: string;
}

interface ClientInfoFile {
  id?: string;
  nome?: string;
  dono?: string | null;
  modulos?: string[];
  ativo?: boolean;
  testeAte?: string | null;
}

let clientsDir = join(process.cwd(), "clients");

/** Usado nos testes para apontar para uma pasta de exemplo. */
export function setClientsDir(dir: string): void {
  clientsDir = dir;
}

function readClient(id: string): Tenant | null {
  const dir = join(clientsDir, id);
  const infoFile = join(dir, "cliente.json");
  const envFile = join(dir, ".env");
  if (!existsSync(infoFile) || !existsSync(envFile)) return null;
  const info = JSON.parse(readFileSync(infoFile, "utf8")) as ClientInfoFile;
  const databaseUrl = dotenv.parse(readFileSync(envFile)).DATABASE_URL;
  if (!databaseUrl) return null;
  const trial = info.testeAte ? new Date(info.testeAte) : null;
  return {
    id,
    name: info.nome ?? id,
    ownerDiscordId: info.dono && /^\d{17,20}$/.test(info.dono) ? info.dono : null,
    modules: Array.isArray(info.modulos) ? info.modulos : [],
    active: info.ativo !== false,
    trialUntil: trial && !Number.isNaN(trial.getTime()) ? trial : null,
    databaseUrl,
  };
}

/** A loja do Kernyx e os clientes cadastrados (ativos ou não). */
export function listTenants(): Tenant[] {
  const tenants: Tenant[] = [
    {
      id: "kernyx",
      name: "Kernyx",
      ownerDiscordId: null,
      modules: ["loja", "seguranca"],
      active: true,
      trialUntil: null,
      databaseUrl: env.DATABASE_URL,
    },
  ];
  if (!existsSync(clientsDir)) return tenants;
  for (const id of readdirSync(clientsDir)) {
    if (id.startsWith("_") || !TENANT_ID_PATTERN.test(id) || id === "kernyx") continue;
    const tenant = readClient(id);
    if (tenant) tenants.push(tenant);
  }
  return tenants;
}

/** Uma loja pelo id (só ids válidos; nada de caminhos como "../"). */
export function findTenant(id: string): Tenant | null {
  if (!TENANT_ID_PATTERN.test(id)) return null;
  return listTenants().find((t) => t.id === id) ?? null;
}

/**
 * Token e servidor do bot de uma loja (central: o .env da raiz; cliente: clients/<id>/.env). Usado só no
 * servidor (o painel confere com o Discord se a pessoa é da equipe). Nunca vai para tela nem log.
 */
export function tenantDiscordCredentials(tenant: Pick<Tenant, "id">): { token: string; guildId: string } | null {
  if (tenant.id === "kernyx") return { token: env.DISCORD_TOKEN, guildId: env.DISCORD_GUILD_ID };
  if (!TENANT_ID_PATTERN.test(tenant.id)) return null;
  const envFile = join(clientsDir, tenant.id, ".env");
  if (!existsSync(envFile)) return null;
  const parsed = dotenv.parse(readFileSync(envFile));
  if (!parsed.DISCORD_TOKEN || !/^\d{17,20}$/.test(parsed.DISCORD_GUILD_ID ?? "")) return null;
  return { token: parsed.DISCORD_TOKEN, guildId: parsed.DISCORD_GUILD_ID! };
}

const clients = new Map<string, PrismaClient>();
const OTHER_STORE_POOL = 2;

/**
 * Conexão com o banco (schema) de outra loja (a central lendo os clientes: monitor dos bots, sinais, licença,
 * site). Reaproveitada entre chamadas, com pool pequeno (2): as rotinas passam pelas lojas uma por vez, e um
 * pool de 5 por cliente somava conexões demais no PostgreSQL com muitos clientes.
 */
export function tenantDb(tenant: Pick<Tenant, "databaseUrl">): PrismaClient {
  if (tenant.databaseUrl === env.DATABASE_URL) return prisma; // o próprio banco deste processo
  let client = clients.get(tenant.databaseUrl);
  if (!client) {
    client = createPrismaClient(tenant.databaseUrl, { max: OTHER_STORE_POOL });
    clients.set(tenant.databaseUrl, client);
  }
  return client;
}

export async function closeTenantDbs(): Promise<void> {
  await Promise.all([...clients.values()].map((c) => c.$disconnect().catch(() => undefined)));
  clients.clear();
}
