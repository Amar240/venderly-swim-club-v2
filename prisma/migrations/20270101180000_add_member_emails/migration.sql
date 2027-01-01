-- AlterTable
ALTER TABLE "clubs" ADD COLUMN     "contact_email" TEXT,
ADD COLUMN     "welcome_emails_started_at" TIMESTAMP(3);

-- CreateTable
CREATE TABLE "member_emails" (
    "id" TEXT NOT NULL,
    "club_id" TEXT NOT NULL,
    "membership_id" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "via" TEXT NOT NULL,
    "status" TEXT NOT NULL,
    "error" TEXT,
    "message_id" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "member_emails_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "member_emails_club_id_created_at_idx" ON "member_emails"("club_id", "created_at");

-- CreateIndex
CREATE INDEX "member_emails_membership_id_kind_created_at_idx" ON "member_emails"("membership_id", "kind", "created_at");

-- AddForeignKey
ALTER TABLE "member_emails" ADD CONSTRAINT "member_emails_club_id_fkey" FOREIGN KEY ("club_id") REFERENCES "clubs"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "member_emails" ADD CONSTRAINT "member_emails_membership_id_fkey" FOREIGN KEY ("membership_id") REFERENCES "memberships"("id") ON DELETE CASCADE ON UPDATE CASCADE;
