-- CreateEnum
CREATE TYPE "PaymentIntegrationStatus" AS ENUM ('CONNECTED', 'ERROR', 'EXPIRED', 'REVOKED', 'DISCONNECTED');

-- AlterTable
ALTER TABLE "orders" ADD COLUMN     "payment_integration_id" TEXT,
ADD COLUMN     "pix_copy_paste" TEXT,
ADD COLUMN     "provider_checked_at" TIMESTAMP(3),
ADD COLUMN     "provider_error" TEXT,
ADD COLUMN     "provider_order_id" TEXT,
ADD COLUMN     "provider_payment_id" TEXT,
ADD COLUMN     "provider_status" TEXT;

-- CreateTable
CREATE TABLE "payment_integrations" (
    "id" TEXT NOT NULL,
    "provider" TEXT NOT NULL DEFAULT 'MERCADO_PAGO',
    "status" "PaymentIntegrationStatus" NOT NULL DEFAULT 'CONNECTED',
    "account_id" TEXT NOT NULL,
    "account_name" TEXT,
    "account_email_hint" TEXT,
    "access_token_enc" TEXT,
    "refresh_token_enc" TEXT,
    "token_expires_at" TIMESTAMP(3),
    "scope" TEXT,
    "live_mode" BOOLEAN NOT NULL DEFAULT true,
    "connected_by" TEXT NOT NULL,
    "connected_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "last_checked_at" TIMESTAMP(3),
    "last_error" TEXT,
    "disconnected_at" TIMESTAMP(3),
    "disconnected_by" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "payment_integrations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "payment_events" (
    "id" TEXT NOT NULL,
    "order_id" TEXT,
    "integration_id" TEXT,
    "source" TEXT NOT NULL,
    "provider_order_id" TEXT,
    "provider_status" TEXT,
    "outcome" TEXT NOT NULL,
    "detail" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "payment_events_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "oauth_states" (
    "id" TEXT NOT NULL,
    "state_hash" TEXT NOT NULL,
    "tenant_id" TEXT NOT NULL,
    "discord_user_id" TEXT NOT NULL,
    "guild_id" TEXT NOT NULL,
    "code_verifier_enc" TEXT NOT NULL,
    "expires_at" TIMESTAMP(3) NOT NULL,
    "used_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "oauth_states_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "webhook_events" (
    "id" TEXT NOT NULL,
    "provider" TEXT NOT NULL DEFAULT 'MERCADO_PAGO',
    "dedupe_key" TEXT NOT NULL,
    "topic" TEXT NOT NULL,
    "action" TEXT,
    "resource_id" TEXT NOT NULL,
    "account_id" TEXT,
    "payload" JSONB NOT NULL,
    "dispatched_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "webhook_events_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "payment_integrations_provider_status_idx" ON "payment_integrations"("provider", "status");

-- CreateIndex
CREATE INDEX "payment_integrations_account_id_idx" ON "payment_integrations"("account_id");

-- CreateIndex
CREATE INDEX "payment_events_order_id_created_at_idx" ON "payment_events"("order_id", "created_at");

-- CreateIndex
CREATE INDEX "payment_events_created_at_idx" ON "payment_events"("created_at");

-- CreateIndex
CREATE UNIQUE INDEX "oauth_states_state_hash_key" ON "oauth_states"("state_hash");

-- CreateIndex
CREATE INDEX "oauth_states_expires_at_idx" ON "oauth_states"("expires_at");

-- CreateIndex
CREATE UNIQUE INDEX "webhook_events_dedupe_key_key" ON "webhook_events"("dedupe_key");

-- CreateIndex
CREATE INDEX "webhook_events_account_id_created_at_idx" ON "webhook_events"("account_id", "created_at");

-- CreateIndex
CREATE UNIQUE INDEX "orders_provider_order_id_key" ON "orders"("provider_order_id");

-- CreateIndex
CREATE INDEX "orders_payment_method_status_idx" ON "orders"("payment_method", "status");

-- CreateIndex
CREATE INDEX "orders_payment_integration_id_idx" ON "orders"("payment_integration_id");

-- AddForeignKey
ALTER TABLE "orders" ADD CONSTRAINT "orders_payment_integration_id_fkey" FOREIGN KEY ("payment_integration_id") REFERENCES "payment_integrations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payment_events" ADD CONSTRAINT "payment_events_order_id_fkey" FOREIGN KEY ("order_id") REFERENCES "orders"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payment_events" ADD CONSTRAINT "payment_events_integration_id_fkey" FOREIGN KEY ("integration_id") REFERENCES "payment_integrations"("id") ON DELETE SET NULL ON UPDATE CASCADE;
