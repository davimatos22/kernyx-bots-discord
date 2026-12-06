-- CreateEnum
CREATE TYPE "ModActionType" AS ENUM ('WARN', 'TIMEOUT', 'UNTIMEOUT', 'KICK', 'BAN', 'UNBAN', 'PURGE', 'AUTOMOD');

-- CreateTable
CREATE TABLE "mod_actions" (
    "id" TEXT NOT NULL,
    "target_id" TEXT NOT NULL,
    "target_name" TEXT NOT NULL,
    "moderator_id" TEXT NOT NULL,
    "type" "ModActionType" NOT NULL,
    "reason" TEXT,
    "duration_minutes" INTEGER,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "mod_actions_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "mod_actions_target_id_created_at_idx" ON "mod_actions"("target_id", "created_at");
