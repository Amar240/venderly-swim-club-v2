-- CreateTable
CREATE TABLE "guest_passes" (
    "id" TEXT NOT NULL,
    "club_id" TEXT NOT NULL,
    "membership_id" TEXT NOT NULL,
    "ticket_type" TEXT NOT NULL,
    "amount_cents" INTEGER NOT NULL,
    "status" TEXT NOT NULL,
    "source" TEXT NOT NULL,
    "granted_by_staff_id" TEXT,
    "note" TEXT,
    "used_at" TIMESTAMP(3),
    "used_checkin_event_id" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "guest_passes_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "guest_passes_club_id_membership_id_status_idx" ON "guest_passes"("club_id", "membership_id", "status");

-- AddForeignKey
ALTER TABLE "guest_passes" ADD CONSTRAINT "guest_passes_club_id_fkey" FOREIGN KEY ("club_id") REFERENCES "clubs"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "guest_passes" ADD CONSTRAINT "guest_passes_membership_id_fkey" FOREIGN KEY ("membership_id") REFERENCES "memberships"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- Passes added to registration households before this had no kind. Keep each one, as an adult pass.
INSERT INTO "guest_passes" ("id", "club_id", "membership_id", "ticket_type", "amount_cents", "status", "source", "note", "created_at", "updated_at")
SELECT
    gen_random_uuid()::text,
    m."club_id",
    m."id",
    'adult',
    COALESCE(s."guest_pass_adult_cents", 0),
    CASE WHEN n.number <= m."guest_passes_used" THEN 'used' ELSE 'available' END,
    'granted',
    'Added before single passes',
    timezone('UTC', now()),
    timezone('UTC', now())
FROM "memberships" m
LEFT JOIN "club_settings" s ON s."club_id" = m."club_id"
CROSS JOIN LATERAL generate_series(1, GREATEST(m."guest_passes_total", m."guest_passes_used")) AS n(number)
WHERE m."source" = 'ghl_registration';

-- The counters equal the passes from now on, also where more were used than there were.
UPDATE "memberships" SET "guest_passes_total" = "guest_passes_used"
WHERE "source" = 'ghl_registration' AND "guest_passes_used" > "guest_passes_total";
