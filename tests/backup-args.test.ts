// O backup só leva o que é da loja: na central (sem ?schema=), nada dos testes automáticos
// (loja_test, loja_test_2...) nem das lojas dos clientes (cada cliente tem o próprio backup).
// E um backup grande demais para o Discord é recusado sem carregar o arquivo inteiro na memória.
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import * as fs from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { MAX_OFFSITE_BYTES, pgDumpArgs, sendBackupOffsite } from "../src/lib/backup.js";

vi.mock("node:fs", async (original) => {
  const actual = await original<typeof import("node:fs")>();
  return { ...actual, readFileSync: vi.fn(actual.readFileSync) };
});

describe("argumentos do pg_dump", () => {
  it("central: exclui todos os schemas de teste e os das lojas dos clientes", () => {
    const args = pgDumpArgs("postgresql://u:p@localhost:5432/loja", "/tmp/x.dump");
    expect(args).toContain("--exclude-schema=loja_test*");
    expect(args).toContain("--exclude-schema=cliente_*");
    expect(args).not.toContain("-n");
  });

  it("loja de cliente: só o schema dela", () => {
    const args = pgDumpArgs("postgresql://u:p@localhost:5432/loja?schema=cliente_joao", "/tmp/x.dump");
    expect(args.join(" ")).toContain("-n cliente_joao");
    expect(args.some((a) => a.startsWith("--exclude-schema"))).toBe(false);
  });

  it("a senha nunca vai na linha de comando", () => {
    expect(pgDumpArgs("postgresql://u:senha-secreta@localhost:5432/loja", "/tmp/x.dump").join(" ")).not.toContain("senha-secreta");
  });
});

describe("cópia fora do servidor", () => {
  it("arquivo grande demais: recusa sem ler o arquivo inteiro", async () => {
    const dir = mkdtempSync(join(tmpdir(), "kernyx-backup-"));
    const path = join(dir, "grande.dump");
    writeFileSync(path, Buffer.alloc(MAX_OFFSITE_BYTES + 1024));
    vi.mocked(fs.readFileSync).mockClear();
    const fetchImpl = vi.fn(async () => new Response(JSON.stringify({ id: "1" }), { status: 200 }));
    expect(await sendBackupOffsite(path, fetchImpl as never)).toBe("too_big");
    expect(vi.mocked(fs.readFileSync).mock.calls.some(([file]) => String(file) === path)).toBe(false);
    rmSync(dir, { recursive: true, force: true });
  });
});
