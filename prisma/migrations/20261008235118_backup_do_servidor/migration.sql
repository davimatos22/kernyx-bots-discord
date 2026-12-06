-- CreateTable
CREATE TABLE "server_backups" (
    "id" TEXT NOT NULL,
    "created_by" TEXT NOT NULL,
    "roles" INTEGER NOT NULL,
    "channels" INTEGER NOT NULL,
    "data" JSONB NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "server_backups_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "server_backups_created_at_idx" ON "server_backups"("created_at");
