-- CreateTable
CREATE TABLE "order_channels" (
    "id" TEXT NOT NULL,
    "order_id" TEXT NOT NULL,
    "discord_id" TEXT NOT NULL,
    "channel_id" TEXT NOT NULL,
    "close_at" TIMESTAMP(3),
    "closed_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "order_channels_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "order_channels_order_id_key" ON "order_channels"("order_id");

-- CreateIndex
CREATE UNIQUE INDEX "order_channels_channel_id_key" ON "order_channels"("channel_id");

-- CreateIndex
CREATE INDEX "order_channels_discord_id_idx" ON "order_channels"("discord_id");

-- AddForeignKey
ALTER TABLE "order_channels" ADD CONSTRAINT "order_channels_order_id_fkey" FOREIGN KEY ("order_id") REFERENCES "orders"("id") ON DELETE CASCADE ON UPDATE CASCADE;
