// Backup do banco: npm run db:backup
//   (sem nada)            faz um backup agora (e manda a cópia criptografada, se BACKUP_WEBHOOK_URL estiver configurado)
//   --abrir ARQUIVO.kbak  abre uma cópia baixada do Discord (precisa da mesma SECRET_KEY) e salva o .dump ao lado
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { listBackups, runDatabaseBackup, sendBackupOffsite } from "../lib/backup.js";
import { decryptFile } from "../lib/crypto.js";

async function backupNow(): Promise<void> {
  const result = await runDatabaseBackup();
  console.log(`✅ Backup salvo em ${result.path} (${Math.round(result.size / 1024)} KB).`);
  if (result.removed > 0) console.log(`🧹 ${result.removed} backup(s) antigo(s) apagado(s).`);
  console.log(`📦 Backups guardados: ${listBackups().length}`);
  let offsite: Awaited<ReturnType<typeof sendBackupOffsite>>;
  try {
    offsite = await sendBackupOffsite(result.path);
  } catch (err) {
    // O backup já está salvo aqui: só a cópia no Discord falhou.
    console.error(`⚠️ O backup ficou salvo neste computador, mas a cópia no canal de backups falhou: ${err instanceof Error ? err.message : String(err)}`);
    process.exitCode = 1;
    return;
  }
  if (offsite === "sent") console.log("☁️ Cópia criptografada guardada no canal de backups do Discord.");
  if (offsite === "too_big") console.log("⚠️ O backup passou de 10 MB e não coube no Discord: guarde uma cópia à mão.");
  if (offsite === "skipped") console.log("ℹ️ Sem BACKUP_WEBHOOK_URL: o backup ficou só neste computador.");
}

function openEncrypted(file: string): void {
  if (!existsSync(file)) throw new Error(`Não achei o arquivo ${file}.`);
  const target = file.replace(/\.kbak$/i, "");
  if (target === file) throw new Error("O arquivo precisa terminar em .kbak (é o que vem do canal de backups).");
  writeFileSync(target, decryptFile(readFileSync(file)));
  console.log(`✅ Backup aberto: ${target}`);
  console.log('Para restaurar num banco vazio: pg_restore --clean --if-exists -d "postgresql://USUARIO:SENHA@localhost:5432/BANCO" ARQUIVO.dump');
}

const args = process.argv.slice(2);
const openIndex = args.indexOf("--abrir");
const task = openIndex >= 0 ? Promise.resolve().then(() => openEncrypted(args[openIndex + 1] ?? "")) : backupNow();

task
  .then(() => process.exit(process.exitCode ?? 0))
  .catch((err: unknown) => {
    console.error("❌ Falha no backup:", err instanceof Error ? err.message : String(err));
    process.exit(1);
  });
