-- CreateTable
CREATE TABLE "person_passes" (
    "id" TEXT NOT NULL,
    "club_id" TEXT NOT NULL,
    "person_id" TEXT NOT NULL,
    "token_hash" TEXT NOT NULL,
    "ciphertext" TEXT NOT NULL,
    "iv" TEXT NOT NULL,
    "auth_tag" TEXT NOT NULL,
    "key_version" INTEGER NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "replaced_at" TIMESTAMP(3),

    CONSTRAINT "person_passes_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "person_passes_person_id_key" ON "person_passes"("person_id");

-- CreateIndex
CREATE UNIQUE INDEX "person_passes_token_hash_key" ON "person_passes"("token_hash");

-- CreateIndex
CREATE INDEX "person_passes_club_id_idx" ON "person_passes"("club_id");

-- AddForeignKey
ALTER TABLE "person_passes" ADD CONSTRAINT "person_passes_club_id_fkey" FOREIGN KEY ("club_id") REFERENCES "clubs"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "person_passes" ADD CONSTRAINT "person_passes_person_id_fkey" FOREIGN KEY ("person_id") REFERENCES "persons"("id") ON DELETE CASCADE ON UPDATE CASCADE;

