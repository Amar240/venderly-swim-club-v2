-- AlterTable
ALTER TABLE "clubs" ADD COLUMN     "webhook_secret_hash" TEXT,
ADD COLUMN     "webhook_secret_set_at" TIMESTAMP(3);
