-- AlterEnum
ALTER TYPE "DeliveryType" ADD VALUE 'ROLE';

-- AlterTable
ALTER TABLE "order_items" ADD COLUMN     "delivery_role_id" TEXT,
ADD COLUMN     "role_days" INTEGER;

-- AlterTable
ALTER TABLE "products" ADD COLUMN     "delivery_role_id" TEXT,
ADD COLUMN     "role_days" INTEGER;

-- CreateTable
CREATE TABLE "role_grants" (
    "id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "role_id" TEXT NOT NULL,
    "product_id" TEXT NOT NULL,
    "expires_at" TIMESTAMP(3),
    "applied_at" TIMESTAMP(3),
    "reminded_at" TIMESTAMP(3),
    "removed_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "role_grants_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "role_grants_removed_at_expires_at_idx" ON "role_grants"("removed_at", "expires_at");

-- CreateIndex
CREATE UNIQUE INDEX "role_grants_user_id_role_id_key" ON "role_grants"("user_id", "role_id");

-- AddForeignKey
ALTER TABLE "role_grants" ADD CONSTRAINT "role_grants_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
