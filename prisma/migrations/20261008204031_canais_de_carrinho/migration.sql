-- CreateTable
CREATE TABLE "cart_channels" (
    "id" TEXT NOT NULL,
    "discord_id" TEXT NOT NULL,
    "channel_id" TEXT NOT NULL,
    "last_activity_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "close_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "cart_channels_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "cart_channels_discord_id_key" ON "cart_channels"("discord_id");

-- CreateIndex
CREATE UNIQUE INDEX "cart_channels_channel_id_key" ON "cart_channels"("channel_id");
