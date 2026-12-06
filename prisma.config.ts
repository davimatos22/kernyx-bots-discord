// Configuração da ferramenta de linha de comando do Prisma (migrations e geração do client).
// O endereço do banco vem do arquivo .env — nunca escreva senhas aqui.
import dotenv from "dotenv";
import { defineConfig, env } from "prisma/config";

dotenv.config({ quiet: true });

export default defineConfig({
  schema: "prisma/schema.prisma",
  migrations: {
    path: "prisma/migrations",
  },
  datasource: {
    url: env("DATABASE_URL"),
  },
});
