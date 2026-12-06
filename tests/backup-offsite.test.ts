// Cópia do backup fora do servidor: vai criptografada para o canal de backups (Discord simulado).
import { randomBytes } from "node:crypto";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { env } from "../src/config/env.js";
import { backupDir, MAX_OFFSITE_BYTES, type OffsiteNotice, offsiteSender, sendBackupOffsite } from "../src/lib/backup.js";
import { decryptFile, encryptFile, SecretError } from "../src/lib/crypto.js";

const dir = mkdtempSync(join(tmpdir(), "kernyx-backup-"));
afterAll(() => {
  rmSync(dir, { recursive: true, force: true });
  rmSync(backupDir(), { recursive: true, force: true });
});

function fakeDiscord(status = 200) {
  const calls: { url: string; method: string; body: unknown }[] = [];
  let next = 1;
  const fetchImpl = (async (url: string, init?: RequestInit) => {
    calls.push({ url, method: init?.method ?? "GET", body: init?.body });
    return new Response(JSON.stringify({ id: String(next++) }), { status });
  }) as unknown as typeof fetch;
  return { calls, fetchImpl };
}

describe("backup fora do servidor", () => {
  it("manda o arquivo criptografado, que só abre com a SECRET_KEY", async () => {
    const original = Buffer.from("PGDMP conteúdo do banco com dados dos clientes");
    const path = join(dir, "loja-2026-10-09_15-00.dump");
    writeFileSync(path, original);
    const discord = fakeDiscord();

    expect(await sendBackupOffsite(path, discord.fetchImpl)).toBe("sent");
    expect(discord.calls).toHaveLength(1);
    expect(discord.calls[0]!.url.endsWith("?wait=true")).toBe(true);
    const form = discord.calls[0]!.body as FormData;
    const file = form.get("files[0]") as File;
    expect(file.name).toBe("kernyx-loja-2026-10-09_15-00.dump.kbak");
    const sent = Buffer.from(await file.arrayBuffer());
    expect(sent.includes(Buffer.from("dados dos clientes"))).toBe(false);
    expect(decryptFile(sent).equals(original)).toBe(true);
    expect(() => decryptFile(sent, Buffer.alloc(32, 9))).toThrow(SecretError);
    expect(String(form.get("payload_json"))).toContain("npm run db:backup -- --abrir");
  });

  it("guarda no canal só as cópias mais novas (como na pasta local)", async () => {
    rmSync(backupDir(), { recursive: true, force: true });
    const path = join(dir, "rotina.dump");
    writeFileSync(path, "dados");
    const discord = fakeDiscord();
    for (let i = 0; i < env.BACKUP_KEEP; i++) await sendBackupOffsite(path, discord.fetchImpl);
    expect(discord.calls.filter((c) => c.method === "DELETE")).toHaveLength(0);

    await sendBackupOffsite(path, discord.fetchImpl);
    const deleted = discord.calls.filter((c) => c.method === "DELETE");
    expect(deleted).toHaveLength(1);
    expect(deleted[0]!.url).toMatch(/\/messages\/1$/); // a mais antiga
  });

  it("backup grande demais: só avisa no canal", async () => {
    const path = join(dir, "grande.dump");
    writeFileSync(path, randomBytes(MAX_OFFSITE_BYTES + 1024));
    const discord = fakeDiscord();
    expect(await sendBackupOffsite(path, discord.fetchImpl)).toBe("too_big");
    expect(JSON.parse(String(discord.calls[0]!.body)).content).toContain("passou do limite");
  });

  it("erro do Discord não mostra o link do webhook", async () => {
    const path = join(dir, "erro.dump");
    writeFileSync(path, "x");
    const error = await sendBackupOffsite(path, fakeDiscord(404).fetchImpl).catch((err: Error) => err);
    expect(error).toBeInstanceOf(Error);
    expect((error as Error).message).toContain("404");
    expect((error as Error).message).not.toContain("webhook-de-teste");
  });

  it("arquivo que não é backup do Kernyx ou foi alterado é recusado", () => {
    expect(() => decryptFile(Buffer.from("qualquer coisa que não é backup"))).toThrow(SecretError);
    const stored = encryptFile(Buffer.from("dados"));
    stored[stored.length - 1]! ^= 1;
    expect(() => decryptFile(stored)).toThrow(SecretError);
  });

  it("falha na cópia: avisa a equipe uma vez, tenta de novo e avisa quando volta", async () => {
    const path = join(dir, "falha.dump");
    writeFileSync(path, "dados");
    let status = 404;
    const fetchImpl = (async (url: string) => {
      if (url.includes("/messages/")) return new Response(null, { status: 204 });
      return new Response(JSON.stringify({ id: "9" }), { status });
    }) as unknown as typeof fetch;
    const notices: OffsiteNotice[] = [];
    const sender = offsiteSender(async (n) => void notices.push(n), fetchImpl);

    expect(await sender.retry()).toBeNull(); // nada pendente
    expect(await sender.send(path)).toBe("failed");
    expect(await sender.retry()).toBe("failed");
    expect(notices).toHaveLength(1); // a falha repetida não é avisada de novo
    expect(notices[0]).toMatchObject({ kind: "failed" });
    expect(JSON.stringify(notices)).not.toContain("webhook-de-teste");

    status = 200;
    expect(await sender.retry()).toBe("sent");
    expect(notices.map((n) => n.kind)).toEqual(["failed", "restored"]);
    expect(await sender.retry()).toBeNull(); // nada mais pendente
  });

  it("backup grande demais também avisa a equipe", async () => {
    const path = join(dir, "grande-aviso.dump");
    writeFileSync(path, randomBytes(MAX_OFFSITE_BYTES + 1024));
    const notices: OffsiteNotice[] = [];
    const sender = offsiteSender(async (n) => void notices.push(n), fakeDiscord().fetchImpl);
    expect(await sender.send(path)).toBe("too_big");
    expect(notices).toEqual([{ kind: "too_big" }]);
  });
});
