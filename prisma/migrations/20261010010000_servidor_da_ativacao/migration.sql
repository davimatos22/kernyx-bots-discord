-- Servidor do cliente na ativação do plano (botão "Informar meu servidor"). Só acrescenta.

-- AlterTable
ALTER TABLE "plan_activations" ADD COLUMN "guild_id" TEXT,
ADD COLUMN "guild_informed_at" TIMESTAMP(3);
