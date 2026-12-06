// Erros técnicos não aparecem crus para os admins das lojas: o detalhe (host do banco, consulta,
// mensagem do pg_dump) fica no log do bot; no Discord vai uma mensagem simples com o código do erro.
import { rmSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";

const audits = vi.hoisted(() => [] as { summary: string }[]);
const backupError = vi.hoisted(() => ({
  message: 'pg_dump terminou com erro (1): connection to server at "10.9.8.7", user "lojabot" failed',
}));
vi.mock("../src/modules/audit/audit.service.js", () => ({
  audit: async (entry: { summary: string }) => void audits.push(entry),
}));
vi.mock("../src/lib/backup.js", async (original) => ({
  ...(await original<typeof import("../src/lib/backup.js")>()),
  runDatabaseBackup: async () => {
    throw new Error(backupError.message);
  },
}));

import { handleInteractionError } from "../src/discord/error-handler.js";
import { backupNow } from "../src/discord/db-backup.js";
import { backupDir } from "../src/lib/backup.js";
import { logger } from "../src/lib/logger.js";

describe("erros sem detalhe técnico para quem usa", () => {
  it("/config backup: a falha não mostra o host nem o usuário do banco", async () => {
    vi.spyOn(logger, "error").mockImplementation((() => undefined) as never);
    rmSync(backupDir(), { recursive: true, force: true }); // sem backup recente (o intervalo de 10 min não entra)
    const error = await backupNow("300000000000000001").catch((err: Error) => err);
    expect((error as Error).message).toMatch(/Não consegui fazer o backup/);
    expect((error as Error).message).not.toMatch(/10\.9\.8\.7|lojabot|pg_dump terminou/);
  });

  it("/config backup com pg_dump mais antigo que o banco: diz o que fazer, sem detalhe técnico", async () => {
    vi.spyOn(logger, "error").mockImplementation((() => undefined) as never);
    rmSync(backupDir(), { recursive: true, force: true });
    backupError.message =
      'pg_dump terminou com erro (1): pg_dump: error: aborting because of server version mismatch pg_dump: detail: server version: 17.11 (host "10.9.8.7"); pg_dump version: 16.10';
    const error = await backupNow("300000000000000001").catch((err: Error) => err);
    expect((error as Error).message).toMatch(/pg_dump.*mais antigo que o banco/i);
    expect((error as Error).message).not.toMatch(/10\.9\.8\.7|17\.11|16\.10/);
  });

  it("erro inesperado num clique: o resumo no canal de logs não traz a mensagem crua", async () => {
    vi.spyOn(logger, "error").mockImplementation((() => undefined) as never);
    const interaction = {
      user: { id: "300000000000000002" },
      type: 3,
      customId: "adm:edit:abc",
      isChatInputCommand: () => false,
      isAutocomplete: () => false,
      isRepliable: () => false,
    };
    await handleInteractionError(interaction as never, new Error('Invalid `prisma.order.update()` invocation: SELECT "senha" FROM usuarios'));
    const summary = audits.at(-1)?.summary ?? "";
    expect(summary).toMatch(/Erro inesperado \(ERR-/);
    expect(summary).not.toMatch(/prisma|SELECT|senha/);
  });
});
