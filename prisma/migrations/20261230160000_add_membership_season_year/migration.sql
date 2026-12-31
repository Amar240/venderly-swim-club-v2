ALTER TABLE "memberships" ADD COLUMN "season_year" INTEGER;

-- Postgres treats empty values as different from each other, so the rows already there, which have
-- no season, never conflict.
CREATE UNIQUE INDEX "memberships_club_id_ghl_contact_id_season_year_key"
    ON "memberships"("club_id", "ghl_contact_id", "season_year");
