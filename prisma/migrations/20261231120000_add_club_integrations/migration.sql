-- CreateTable
CREATE TABLE "club_integrations" (
    "id" TEXT NOT NULL,
    "club_id" TEXT NOT NULL,
    "provider" TEXT NOT NULL,
    "ciphertext" TEXT NOT NULL,
    "iv" TEXT NOT NULL,
    "auth_tag" TEXT NOT NULL,
    "key_version" INTEGER NOT NULL,
    "token_last4" TEXT NOT NULL,
    "set_by_staff_id" TEXT NOT NULL,
    "set_at" TIMESTAMP(3) NOT NULL,
    "last_checked_at" TIMESTAMP(3),
    "last_check_result" JSONB,

    CONSTRAINT "club_integrations_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "club_integrations_club_id_provider_key" ON "club_integrations"("club_id", "provider");

-- AddForeignKey
ALTER TABLE "club_integrations" ADD CONSTRAINT "club_integrations_club_id_fkey" FOREIGN KEY ("club_id") REFERENCES "clubs"("id") ON DELETE CASCADE ON UPDATE CASCADE;
