-- New columns start out optional, so the rows already there can be filled in first.
ALTER TABLE "club_settings"
    ADD COLUMN "first_member_cents" INTEGER,
    ADD COLUMN "additional_member_cents" INTEGER,
    ADD COLUMN "max_adults" INTEGER,
    ADD COLUMN "max_children" INTEGER,
    ADD COLUMN "owner_now_cents" INTEGER,
    ADD COLUMN "adult_as_child_fee_cents" INTEGER,
    ADD COLUMN "membership_types" JSONB;

UPDATE "club_settings" SET
    "first_member_cents" = "adult_price_cents",
    "additional_member_cents" = "child_price_cents",
    "max_adults" = 2,
    "max_children" = GREATEST("max_members" - 2, 0),
    "owner_now_cents" = 0,
    "adult_as_child_fee_cents" = 0,
    "membership_types" = '[]'::jsonb;

ALTER TABLE "club_settings"
    ALTER COLUMN "first_member_cents" SET NOT NULL,
    ALTER COLUMN "additional_member_cents" SET NOT NULL,
    ALTER COLUMN "max_adults" SET NOT NULL,
    ALTER COLUMN "max_children" SET NOT NULL,
    ALTER COLUMN "owner_now_cents" SET NOT NULL,
    ALTER COLUMN "adult_as_child_fee_cents" SET NOT NULL,
    ALTER COLUMN "membership_types" SET NOT NULL,
    -- No longer used. Kept because the old code still runs while a deploy applies this migration.
    ALTER COLUMN "adult_price_cents" DROP NOT NULL,
    ALTER COLUMN "child_price_cents" DROP NOT NULL,
    ALTER COLUMN "max_members" DROP NOT NULL;
