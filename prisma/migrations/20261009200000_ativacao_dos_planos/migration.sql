-- Ativação dos planos da loja oficial do Kernyx (prazo de até 72 horas). Só acrescenta.

-- CreateEnum
CREATE TYPE "ActivationStatus" AS ENUM ('WAITING', 'IN_PROGRESS', 'READY', 'ACTIVATED', 'CANCELLED');

-- CreateTable
CREATE TABLE "plan_activations" (
    "id" TEXT NOT NULL,
    "order_id" TEXT NOT NULL,
    "status" "ActivationStatus" NOT NULL DEFAULT 'WAITING',
    "starts_at" TIMESTAMP(3) NOT NULL,
    "due_at" TIMESTAMP(3) NOT NULL,
    "note" TEXT,
    "handled_by" TEXT,
    "started_at" TIMESTAMP(3),
    "ready_at" TIMESTAMP(3),
    "activated_at" TIMESTAMP(3),
    "cancelled_at" TIMESTAMP(3),
    "alerts_sent" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "plan_activations_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "plan_activations_order_id_key" ON "plan_activations"("order_id");

-- CreateIndex
CREATE INDEX "plan_activations_status_due_at_idx" ON "plan_activations"("status", "due_at");

-- AddForeignKey
ALTER TABLE "plan_activations" ADD CONSTRAINT "plan_activations_order_id_fkey" FOREIGN KEY ("order_id") REFERENCES "orders"("id") ON DELETE CASCADE ON UPDATE CASCADE;
