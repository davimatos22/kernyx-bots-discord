// Antes dos testes: cria/atualiza as tabelas no schema de teste ("loja_test").
import { execSync } from "node:child_process";

export default function setup(): void {
  const url = process.env.TEST_DATABASE_URL ?? testUrlFromEnv();
  if (!url) return; // sem banco: os testes de integração são pulados
  const schema = new URL(url).searchParams.get("schema");
  if (!schema || schema === "public") {
    throw new Error("Por segurança, os testes com banco precisam de um schema próprio (ex.: ?schema=loja_test).");
  }
  execSync("npx prisma migrate deploy", { stdio: "ignore", env: { ...process.env, DATABASE_URL: url } });
}

function testUrlFromEnv(): string | undefined {
  // O vitest.config.ts já calculou o endereço e o colocou em DATABASE_URL dos testes;
  // aqui (fora dos testes) refazemos a mesma conta a partir do .env.
  if (!process.env.DATABASE_URL) return undefined;
  const url = new URL(process.env.DATABASE_URL);
  url.searchParams.set("schema", process.env.TEST_SCHEMA ?? "loja_test");
  return url.toString();
}
