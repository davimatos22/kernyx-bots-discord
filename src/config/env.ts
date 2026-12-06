// Lê e valida as variáveis de ambiente (.env).
// Se algo estiver faltando ou errado, o bot para na hora com uma
// mensagem clara — em vez de quebrar de forma confusa depois.
// Os VALORES nunca são impressos, apenas os nomes das variáveis.
import dotenv from "dotenv";
import { z } from "zod";

// ENV_FILE (ou o argumento --env=arquivo) escolhe outro arquivo de configuração:
// o bot da Nyx usa .env.nyx e, no modo "vários clientes", cada cliente tem o seu
// (clients/<id>/.env). Nesse caso, os valores do arquivo valem mais que os herdados do terminal.
const envFile = process.env.ENV_FILE ?? process.argv.find((arg) => arg.startsWith("--env="))?.slice("--env=".length);
dotenv.config({ quiet: true, path: envFile ?? ".env", override: Boolean(envFile) });

const MODULES = ["loja", "seguranca"] as const;
type Module = (typeof MODULES)[number];

/** Campo opcional: deixado em branco no .env ("CHAVE=") conta como não preenchido. */
const blankAsMissing = <T extends z.ZodType>(schema: T) =>
  z.preprocess((value) => (typeof value === "string" && value.trim() === "" ? undefined : value), schema);

const discordId = (name: string) =>
  z
    .string({ error: `${name} não foi preenchido.` })
    .trim()
    .regex(/^\d{17,20}$/, `${name} deve ser um ID numérico do Discord (17 a 20 dígitos).`);

/** TENANT_ID de quem não informou nenhum: uma loja própria comum (sem central e sem cobrança de licença). */
const STANDALONE_TENANT = "loja-propria";

const envSchema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  LOG_LEVEL: z.enum(["fatal", "error", "warn", "info", "debug", "trace"]).default("info"),

  DISCORD_TOKEN: z
    .string({ error: "DISCORD_TOKEN não foi preenchido." })
    .trim()
    .min(50, "DISCORD_TOKEN parece incompleto. Copie novamente no Developer Portal."),
  DISCORD_CLIENT_ID: discordId("DISCORD_CLIENT_ID"),
  DISCORD_GUILD_ID: discordId("DISCORD_GUILD_ID"),

  DATABASE_URL: z
    .string({ error: "DATABASE_URL não foi preenchido." })
    .trim()
    .refine(
      (v) => v.startsWith("postgresql://") || v.startsWith("postgres://"),
      "DATABASE_URL deve começar com postgresql://",
    ),

  /** Módulos ligados, separados por vírgula: loja, seguranca (padrão: os dois). */
  MODULES: z
    .string()
    .default("loja,seguranca")
    .transform((v) => [...new Set(v.split(",").map((m) => m.trim().toLowerCase()).filter(Boolean))])
    .pipe(z.array(z.enum(MODULES, { error: "MODULES aceita: loja, seguranca." })).min(1, "Ligue pelo menos um módulo.")),

  // PIX manual: o QR code é gerado pelo próprio bot (sem intermediário). Opcional: o dono da loja
  // configura a chave em /config pagamentos (o que estiver lá vale mais que estes valores).
  PIX_KEY: z.string().trim().max(77, "PIX_KEY é longa demais.").optional(),
  PIX_MERCHANT_NAME: z.string().trim().optional(),
  PIX_MERCHANT_CITY: z.string().trim().optional(),

  // Backup automático do banco (uma vez por dia, enquanto o bot estiver ligado).
  BACKUP_ENABLED: z
    .enum(["true", "false"], { error: "BACKUP_ENABLED deve ser true ou false." })
    .default("true")
    .transform((v) => v === "true"),
  BACKUP_DIR: z.string().trim().min(1).default("storage/backups"),
  BACKUP_KEEP: z.coerce.number({ error: "BACKUP_KEEP deve ser um número." }).int().min(1).max(365).default(14),
  /** Caminho do pg_dump, se ele não for encontrado sozinho. */
  PG_DUMP_PATH: z.string().trim().optional(),
  /**
   * Webhook de um canal privado do Discord que recebe uma cópia de cada backup, criptografada com a
   * SECRET_KEY (fica fora do servidor: se o disco da hospedagem pifar, os dados continuam salvos).
   */
  BACKUP_WEBHOOK_URL: blankAsMissing(
    z
      .string()
      .trim()
      .regex(
        /^https:\/\/(?:ptb\.|canary\.)?discord(?:app)?\.com\/api\/webhooks\/\d+\/[\w-]+$/,
        "BACKUP_WEBHOOK_URL deve ser o link de um webhook do Discord (Editar canal → Integrações → Webhooks).",
      )
      .optional(),
  ),

  // ------------------------------------------------------------------
  // Vários clientes, licenças e Mercado Pago (tudo opcional).
  // ------------------------------------------------------------------
  /**
   * Identificador desta loja. A central do Kernyx precisa dizer TENANT_ID=kernyx de forma explícita:
   * sem a linha, o bot é uma loja comum (nunca a central, que vê e suspende as lojas de todos).
   */
  TENANT_ID: blankAsMissing(
    z
      .string()
      .trim()
      .regex(/^[a-z0-9][a-z0-9-]{1,28}[a-z0-9]$/, "TENANT_ID deve ter de 3 a 30 letras minúsculas, números ou hífen.")
      .default(STANDALONE_TENANT),
  ),
  /** true nos bots de clientes: sem licença em dia, as vendas pausam. Sem a linha: cobra se for bot de cliente. */
  LICENSE_ENFORCED: blankAsMissing(
    z
      .enum(["true", "false"], { error: "LICENSE_ENFORCED deve ser true ou false." })
      .transform((v) => v === "true")
      .optional(),
  ),
  /** Chave (base64, 32 bytes) que criptografa os acessos do Mercado Pago e assina os links. */
  SECRET_KEY: blankAsMissing(
    z
      .string()
      .trim()
      .refine((v) => Buffer.from(v, "base64").length === 32, "SECRET_KEY deve ter 32 bytes em base64 (gere com: npm run chave).")
      .optional(),
  ),
  /** Endereço público do site do Kernyx (https), usado para conectar o Mercado Pago e receber os avisos. */
  PUBLIC_URL: blankAsMissing(
    z
      .string()
      .trim()
      .url("PUBLIC_URL deve ser um endereço completo, como https://kernyx.com.br")
      .refine((v) => v.startsWith("https://") || v.startsWith("http://localhost"), "PUBLIC_URL precisa começar com https://")
      .transform((v) => v.replace(/\/+$/, ""))
      .optional(),
  ),
  /** Aplicativo do Kernyx no painel de desenvolvedores do Mercado Pago. */
  MP_CLIENT_ID: blankAsMissing(z.string().trim().min(1).optional()),
  MP_CLIENT_SECRET: blankAsMissing(z.string().trim().min(1).optional()),
  /** Assinatura secreta dos avisos (webhooks) do aplicativo no Mercado Pago. */
  MP_WEBHOOK_SECRET: blankAsMissing(z.string().trim().min(1).optional()),
  /** Porta do site do Kernyx (o HTTPS fica no proxy da hospedagem). */
  WEB_PORT: blankAsMissing(z.coerce.number({ error: "WEB_PORT deve ser um número." }).int().min(1).max(65535).default(8080)),
  /** Painel web (dashboard): segredo do aplicativo do Discord usado no login (Developer Portal → OAuth2). */
  DISCORD_CLIENT_SECRET: blankAsMissing(z.string().trim().min(16, "DISCORD_CLIENT_SECRET parece curto demais.").optional()),
  /** Endereço do painel, como quem usa digita (ex.: http://localhost:8090 ou https://painel.kernyxbot.com.br). */
  PAINEL_URL: blankAsMissing(
    z
      .string()
      .trim()
      .url("PAINEL_URL deve ser um endereço completo, como https://painel.kernyxbot.com.br")
      .refine(
        (v) => v.startsWith("https://") || /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?(\/|$)/.test(v),
        "PAINEL_URL precisa começar com https:// (ou ser http://localhost no computador)",
      )
      // O painel fica na raiz do endereço (os links das páginas começam com /): nada de /pasta, ? ou #.
      .refine((v) => {
        const url = new URL(v);
        return url.pathname.replace(/\/+$/, "") === "" && !url.search && !url.hash;
      }, "PAINEL_URL é só o endereço, sem caminho no fim (ex.: https://painel.kernyxbot.com.br, não .../painel)")
      .transform((v) => v.replace(/\/+$/, ""))
      .optional(),
  ),
  /** Porta do painel na máquina (o HTTPS fica no proxy da hospedagem). */
  PAINEL_PORT: blankAsMissing(z.coerce.number({ error: "PAINEL_PORT deve ser um número." }).int().min(1).max(65535).default(8090)),
  /** IDs do Discord de quem opera o Kernyx (veem a central no painel), separados por vírgula. */
  PAINEL_OPERADORES: blankAsMissing(
    z
      .string()
      .trim()
      .transform((v) => v.split(",").map((id) => id.trim()).filter(Boolean))
      .refine((ids) => ids.every((id) => /^\d{17,20}$/.test(id)), "PAINEL_OPERADORES deve ter só IDs do Discord separados por vírgula.")
      .optional(),
  ),
});

type Env = Omit<z.infer<typeof envSchema>, "LICENSE_ENFORCED"> & { LICENSE_ENFORCED: boolean };

function withDefaults(data: z.infer<typeof envSchema>): Env {
  // Bot de cliente (TENANT_ID próprio): cobra licença mesmo se a linha LICENSE_ENFORCED sumir do .env.
  const isClient = data.TENANT_ID !== "kernyx" && data.TENANT_ID !== STANDALONE_TENANT;
  return { ...data, LICENSE_ENFORCED: data.LICENSE_ENFORCED ?? isClient };
}

/** Valida um conjunto de variáveis (lança erro se algo estiver errado). Usado pelos testes. */
export function parseEnv(raw: Record<string, string | undefined>): Env {
  return withDefaults(envSchema.parse(raw));
}

function loadEnv(): Env {
  const result = envSchema.safeParse(process.env);
  if (!result.success) {
    console.error("\n❌ Configuração inválida no arquivo .env:\n");
    for (const issue of result.error.issues) {
      const variable = issue.path.join(".") || "(desconhecida)";
      console.error(`   • ${variable}: ${issue.message}`);
    }
    console.error(
      `\nConfira o arquivo ${process.env.ENV_FILE ?? ".env"} (use o .env.example como modelo) e tente novamente.\n`,
    );
    process.exit(1);
  }
  return withDefaults(result.data);
}

export const env = loadEnv();

export function hasModule(module: Module): boolean {
  return env.MODULES.includes(module);
}

/** Loja do próprio Kernyx (central): vende os planos e cuida das licenças dos clientes. */
export function isCentral(): boolean {
  return env.TENANT_ID === "kernyx";
}

/**
 * Configuração do painel web. null quando falta algo para o login (segredo do Discord, endereço ou
 * SECRET_KEY): aí o painel abre só com um aviso. `secure` = cookies só por HTTPS.
 */
export function painelConfig(): {
  url: string;
  clientId: string;
  clientSecret: string;
  port: number;
  operators: string[];
  secure: boolean;
} | null {
  if (!env.DISCORD_CLIENT_SECRET || !env.PAINEL_URL || !env.SECRET_KEY) return null;
  return {
    url: env.PAINEL_URL,
    clientId: env.DISCORD_CLIENT_ID,
    clientSecret: env.DISCORD_CLIENT_SECRET,
    port: env.PAINEL_PORT,
    operators: env.PAINEL_OPERADORES ?? [],
    secure: env.PAINEL_URL.startsWith("https://"),
  };
}

/**
 * Configuração do Mercado Pago. null quando falta algo: aí a loja só oferece o PIX manual.
 * `oauth` diz se dá para conectar contas (precisa do site com HTTPS).
 */
export function mercadoPagoConfig(): {
  clientId: string;
  clientSecret: string;
  publicUrl: string | null;
  webhookSecret: string | null;
} | null {
  if (!env.MP_CLIENT_ID || !env.MP_CLIENT_SECRET || !env.SECRET_KEY) return null;
  return {
    clientId: env.MP_CLIENT_ID,
    clientSecret: env.MP_CLIENT_SECRET,
    publicUrl: env.PUBLIC_URL ?? null,
    webhookSecret: env.MP_WEBHOOK_SECRET ?? null,
  };
}

