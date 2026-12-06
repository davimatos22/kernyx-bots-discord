-- CreateTable
CREATE TABLE "dashboard_commands" (
    "id" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "payload" JSONB NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'PENDING',
    "requested_by" TEXT NOT NULL,
    "request_key" TEXT NOT NULL,
    "message" TEXT,
    "error_code" TEXT,
    "result" JSONB,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expires_at" TIMESTAMP(3) NOT NULL,
    "started_at" TIMESTAMP(3),
    "finished_at" TIMESTAMP(3),

    CONSTRAINT "dashboard_commands_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "dashboard_commands_request_key_key" ON "dashboard_commands"("request_key");

-- CreateIndex
CREATE INDEX "dashboard_commands_status_created_at_idx" ON "dashboard_commands"("status", "created_at");
