-- CreateTable
CREATE TABLE "household_links" (
    "id" TEXT NOT NULL,
    "club_id" TEXT NOT NULL,
    "membership_id" TEXT NOT NULL,
    "token_hash" TEXT NOT NULL,
    "ciphertext" TEXT NOT NULL,
    "iv" TEXT NOT NULL,
    "auth_tag" TEXT NOT NULL,
    "key_version" INTEGER NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "replaced_at" TIMESTAMP(3),

    CONSTRAINT "household_links_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "household_links_membership_id_key" ON "household_links"("membership_id");

-- CreateIndex
CREATE UNIQUE INDEX "household_links_token_hash_key" ON "household_links"("token_hash");

-- CreateIndex
CREATE INDEX "household_links_club_id_idx" ON "household_links"("club_id");

-- AddForeignKey
ALTER TABLE "household_links" ADD CONSTRAINT "household_links_club_id_fkey" FOREIGN KEY ("club_id") REFERENCES "clubs"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "household_links" ADD CONSTRAINT "household_links_membership_id_fkey" FOREIGN KEY ("membership_id") REFERENCES "memberships"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- A family can change its own household, so an edit no longer always has a staff member.
ALTER TABLE "member_edit_logs" ALTER COLUMN "staff_id" DROP NOT NULL;
ALTER TABLE "member_edit_logs" ADD COLUMN "changed_by" TEXT NOT NULL DEFAULT 'staff';

-- Prisma does not know about checks, so this one lives only here.
ALTER TABLE "member_edit_logs" ADD CONSTRAINT "member_edit_logs_changed_by_check"
  CHECK (("changed_by" = 'staff' AND "staff_id" IS NOT NULL)
      OR ("changed_by" = 'family' AND "staff_id" IS NULL));
