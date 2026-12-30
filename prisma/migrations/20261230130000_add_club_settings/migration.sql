-- CreateTable
CREATE TABLE "club_settings" (
    "id" TEXT NOT NULL,
    "club_id" TEXT NOT NULL,
    "season_year" INTEGER NOT NULL,
    "adult_price_cents" INTEGER NOT NULL,
    "child_price_cents" INTEGER NOT NULL,
    "child_max_age" INTEGER NOT NULL,
    "max_members" INTEGER NOT NULL,
    "babysitter_price_cents" INTEGER NOT NULL,
    "babysitter_limit" INTEGER NOT NULL,
    "guest_pass_adult_cents" INTEGER NOT NULL,
    "guest_pass_child_cents" INTEGER NOT NULL,
    "updated_by_staff_id" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "club_settings_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "club_settings_changes" (
    "id" TEXT NOT NULL,
    "club_id" TEXT NOT NULL,
    "staff_id" TEXT NOT NULL,
    "before" JSONB,
    "after" JSONB NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "club_settings_changes_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "club_settings_club_id_key" ON "club_settings"("club_id");

-- CreateIndex
CREATE INDEX "club_settings_changes_club_id_created_at_idx" ON "club_settings_changes"("club_id", "created_at");

-- AddForeignKey
ALTER TABLE "club_settings" ADD CONSTRAINT "club_settings_club_id_fkey" FOREIGN KEY ("club_id") REFERENCES "clubs"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "club_settings_changes" ADD CONSTRAINT "club_settings_changes_club_id_fkey" FOREIGN KEY ("club_id") REFERENCES "clubs"("id") ON DELETE CASCADE ON UPDATE CASCADE;
