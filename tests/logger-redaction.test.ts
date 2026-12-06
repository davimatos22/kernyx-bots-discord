// Erros do Discord carregam o pedido inteiro (requestBody): quando uma DM de entrega falha
// (DM fechada é comum), o log não pode guardar as chaves, links e arquivos vendidos, nem o
// token da interação que vai na URL.
import { DiscordAPIError } from "discord.js";
import { describe, expect, it } from "vitest";
import { serializeError } from "../src/lib/logger.js";

function deliveryFailure(): DiscordAPIError {
  return new DiscordAPIError(
    { code: 50007, message: "Cannot send messages to this user" },
    50007,
    403,
    "POST",
    "https://discord.com/api/v10/webhooks/123456789012345678/aW50ZXJhY3Rpb246dG9rZW4tc2VjcmV0by1kYS1pbnRlcmFjYW8/messages/@original",
    {
      body: { components: [{ type: 17, components: [{ type: 10, content: "Sua chave: CHAVE-SECRETA-123" }] }] },
      files: [{ name: "entrega.txt", data: Buffer.from("ARQUIVO-SECRETO-456") }],
    },
  );
}

describe("log sem o conteúdo das entregas", () => {
  it("o erro do Discord vai para o log sem o que foi enviado e sem o token da URL", () => {
    const logged = JSON.stringify(serializeError(deliveryFailure()));
    expect(logged).not.toContain("CHAVE-SECRETA-123");
    expect(logged).not.toContain("ARQUIVO-SECRETO-456");
    expect(logged).not.toContain("tokenLXNlY3JldG8");
    expect(logged).not.toContain("aW50ZXJhY3Rpb246dG9rZW4tc2VjcmV0by1kYS1pbnRlcmFjYW8");
    // O que ajuda a investigar continua: código, status, método e a mensagem do Discord.
    expect(logged).toContain("50007");
    expect(logged).toContain("403");
    expect(logged).toContain("Cannot send messages to this user");
  });

  it("erro vazio (Promise.reject(null)) não derruba o log", () => {
    expect(serializeError(null)).toBeNull();
    expect(serializeError("texto")).toBe("texto");
  });

  it("erros comuns continuam iguais", () => {
    const logged = serializeError(new Error("falhou")) as { message: string; stack?: string };
    expect(logged.message).toBe("falhou");
    expect(logged.stack).toContain("falhou");
  });
});
