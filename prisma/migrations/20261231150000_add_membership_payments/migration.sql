-- CreateTable
CREATE TABLE "membership_payments" (
    "id" TEXT NOT NULL,
    "club_id" TEXT NOT NULL,
    "membership_id" TEXT NOT NULL,
    "provider" TEXT NOT NULL,
    "transaction_id" TEXT NOT NULL,
    "amount_cents" INTEGER NOT NULL,
    "currency" TEXT NOT NULL,
    "refunded_cents" INTEGER NOT NULL DEFAULT 0,
    "live_mode" BOOLEAN NOT NULL,
    "paid_at" TIMESTAMP(3) NOT NULL,
    "charge_id" TEXT,
    "submission_id" TEXT,
    "source" TEXT NOT NULL,
    "confirmed_by_staff_id" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "membership_payments_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "membership_payments_club_id_membership_id_idx" ON "membership_payments"("club_id", "membership_id");

-- CreateIndex
CREATE UNIQUE INDEX "membership_payments_club_id_provider_transaction_id_key" ON "membership_payments"("club_id", "provider", "transaction_id");

-- AddForeignKey
ALTER TABLE "membership_payments" ADD CONSTRAINT "membership_payments_club_id_fkey" FOREIGN KEY ("club_id") REFERENCES "clubs"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "membership_payments" ADD CONSTRAINT "membership_payments_membership_id_fkey" FOREIGN KEY ("membership_id") REFERENCES "memberships"("id") ON DELETE CASCADE ON UPDATE CASCADE;

