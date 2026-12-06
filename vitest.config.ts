// Testes automáticos.
//  - tests/*.test.ts: testes rápidos, sem banco.
//  - tests/integration/*.test.ts: testes com o banco, num schema separado ("loja_test"),
//    que nunca toca nos dados da loja. Rodam quando há um banco disponível.
import { tmpdir } from "node:os";
import { join } from "node:path";
import dotenv from "dotenv";
import { defineConfig } from "vitest/config";

dotenv.config({ quiet: true });

/**
 * Banco de teste: TEST_DATABASE_URL ou o mesmo banco do .env com o schema "loja_test".
 * TEST_SCHEMA=loja_test_2 (sempre começando com loja_test) roda os testes num schema à parte, para duas execuções ao mesmo tempo.
 */
function testDatabaseUrl(): string | undefined {
  if (process.env.TEST_DATABASE_URL) return process.env.TEST_DATABASE_URL;
  if (!process.env.DATABASE_URL) return undefined;
  const url = new URL(process.env.DATABASE_URL);
  url.searchParams.set("schema", process.env.TEST_SCHEMA ?? "loja_test");
  return url.toString();
}

const databaseUrl = testDatabaseUrl();

export default defineConfig({
  test: {
    include: ["tests/**/*.test.ts"],
    environment: "node",
    globalSetup: ["tests/integration/global-setup.ts"],
    // Os testes com banco rodam em sequência (eles limpam as tabelas entre si).
    fileParallelism: false,
    testTimeout: 30_000,
    env: {
      NODE_ENV: "test",
      LOG_LEVEL: "warn",
      DISCORD_TOKEN: process.env.DISCORD_TOKEN ?? "x".repeat(70),
      DISCORD_CLIENT_ID: process.env.DISCORD_CLIENT_ID ?? "100000000000000000",
      DISCORD_GUILD_ID: process.env.DISCORD_GUILD_ID ?? "100000000000000001",
      PIX_KEY: "123e4567-e89b-12d3-a456-426614174000",
      PIX_MERCHANT_NAME: "Loja Teste",
      PIX_MERCHANT_CITY: "Sao Paulo",
      BACKUP_ENABLED: "false",
      BACKUP_DIR: join(tmpdir(), "kernyx-testes-backup"),
      // Canal de backups falso: os testes simulam o Discord (nada é enviado).
      BACKUP_WEBHOOK_URL: "https://discord.com/api/webhooks/100000000000000002/webhook-de-teste",
      // Mercado Pago dos testes: tudo falso (o "Mercado Pago" é simulado em tests/fixtures/fake-mercadopago.ts).
      TENANT_ID: "kernyx",
      LICENSE_ENFORCED: "false",
      SECRET_KEY: "BwcHBwcHBwcHBwcHBwcHBwcHBwcHBwcHBwcHBwcHBwc=",
      PUBLIC_URL: "https://kernyx.test",
      MP_CLIENT_ID: "app-teste",
      MP_CLIENT_SECRET: "segredo-de-teste",
      MP_WEBHOOK_SECRET: "assinatura-de-teste",
      DATABASE_URL: databaseUrl ?? "postgresql://sem-banco:5432/teste?schema=loja_test",
      HAS_TEST_DATABASE: databaseUrl ? "true" : "false",
    },
  },
});
