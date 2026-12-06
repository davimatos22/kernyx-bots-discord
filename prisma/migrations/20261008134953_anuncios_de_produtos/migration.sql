-- CreateTable
CREATE TABLE "product_posts" (
    "id" TEXT NOT NULL,
    "product_id" TEXT NOT NULL,
    "channel_id" TEXT NOT NULL,
    "message_id" TEXT NOT NULL,
    "mention" TEXT,
    "created_by" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "product_posts_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "product_posts_message_id_key" ON "product_posts"("message_id");

-- CreateIndex
CREATE INDEX "product_posts_product_id_idx" ON "product_posts"("product_id");

-- AddForeignKey
ALTER TABLE "product_posts" ADD CONSTRAINT "product_posts_product_id_fkey" FOREIGN KEY ("product_id") REFERENCES "products"("id") ON DELETE CASCADE ON UPDATE CASCADE;
