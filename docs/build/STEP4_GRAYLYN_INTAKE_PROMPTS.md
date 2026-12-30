# Step 4 — Connect Graylyn: Claude Code prompts

Goal: a family submits Graylyn's 2027 form in test mode, and the household appears in the sandbox
with the price checked. Read `docs/integration/GHL_STRIPE_INTEGRATION.md` first; it explains how
the form works and why the price must be recomputed.

Run in order: 4.1, 4.2, then the capture steps, then 4.3, then 4.4. One prompt per Claude Code
turn. After each: read the diff, run the tests, commit by hand.

Three facts about the code that shape these prompts:

- The sandbox runs with `APP_MODE=pilot`, and in pilot mode `/webhooks` is not mounted at all
  (`src/routes/index.ts`). The new registration route has to be mounted in pilot mode too.
- Today there is one webhook secret for the whole service (`WEBHOOK_SECRET`). With many clubs,
  each club needs its own, so one club's secret can never post into another club.
- The existing sign-up handler (`src/handlers/signup.ts`) reads the field names of Wedgewood's
  form. Graylyn's form sends different fields, so it gets its own route. The Wedgewood routes are
  not changed.

4.1 can be built before the Step 3 deploy, so one deploy carries Step 2 and 4.1 together.

---

## Prompt 4.1 — A webhook secret per club, and a route that receives registrations

```
Read CLAUDE.md, docs/build/ROADMAP.md and docs/integration/GHL_STRIPE_INTEGRATION.md first.

Step 4, piece 1 of 4. Each club gets its own webhook secret, and a new route receives
registrations. In this piece the route only checks the secret and records what arrived. It does
not create members yet.

Do not change src/middleware/webhookAuth.ts, the four routes in src/routes/webhooks.ts, or their
handlers. Wedgewood depends on them.

Database, one additive migration named add_club_webhook_secret:
- Club.webhookSecretHash  String?   @map("webhook_secret_hash")
- Club.webhookSecretSetAt DateTime? @map("webhook_secret_set_at")

Platform API, behind platformAuth, in src/handlers/platform.ts:
- POST /api/v1/platform/clubs/:id/webhook-secret
  Makes a random secret (32 bytes, base64url), stores only its SHA-256 hash and the time,
  returns the secret once, and writes a PlatformAuditLog row (action
  "club.webhook_secret.set", nothing secret in metadata). Calling it again replaces the secret.
- GET /api/v1/platform/clubs also returns webhookSecretSetAt. Never return the hash.

New route POST /webhooks/ghl/registration, in its own router file, mounted in pilot and full
modes in src/routes/index.ts. Not in demo mode. Steps, in this order:
1. Read the GoHighLevel location id from the body with getGhlLocationId.
2. Find the active club with that ghlLocationId. It must have a webhookSecretHash.
3. Compare the SHA-256 of the X-Webhook-Secret header with the stored hash using
   crypto.timingSafeEqual. The global WEBHOOK_SECRET must not work on this route.
4. Unknown location, club without a secret, missing header and wrong header all return the same
   401 INVALID_WEBHOOK_SECRET, so a caller cannot tell which it was.
5. Count failed attempts per address with src/lib/signInLimits.ts (new scope "webhook.ip",
   30 per 15 minutes). Correct calls are not counted.
6. On success, store the event in webhook_events with endpoint "registration" and the club id,
   status RECEIVED, and answer 202 { status: "ok", data: { received: true } }.
Check that the existing webhook cleanup job also removes old "registration" events, and tell me
how long raw payloads are kept.

Frontend, ClubDetailPanel in the Venderly workspace: a "GoHighLevel connection" section showing
- the club's GoHighLevel location id,
- whether a secret is set, and when,
- "Create secret", or "Replace secret" with a confirm step that says the old one stops working,
- the new secret once, with Copy and the line "You will not see this again",
- the address to paste into GoHighLevel: window.location.origin + "/webhooks/ghl/registration".
Follow docs/design/DESIGN_SYSTEM.md.

Tests: unit tests for the hash compare; integration tests for the route (right secret, wrong
secret, club without a secret, unknown location, global secret refused, another club's secret
refused, limit reached) and for the platform endpoint (platform admin only, audit row written,
second call replaces the first). Run lint, typecheck, unit and integration tests.

Tell me if any middleware order makes this impossible as written, before working around it.
```

## Prompt 4.2 — Pricing settings

```
Read CLAUDE.md, docs/design/DESIGN_SYSTEM.md and docs/design/reference/pricing.html first.

Step 4, piece 2 of 4. Club admins set their own prices. Nothing reads these prices yet except
the page itself and the pricing function; registration intake uses them in piece 3.

Database, one additive migration named add_club_settings:
- model ClubSettings, table club_settings: id, clubId (unique, relation to Club, onDelete
  Cascade), seasonYear Int, adultPriceCents Int, childPriceCents Int, childMaxAge Int,
  maxMembers Int, babysitterPriceCents Int, babysitterLimit Int, guestPassAdultCents Int,
  guestPassChildCents Int, updatedByStaffId String?, createdAt, updatedAt.
- model ClubSettingsChange, table club_settings_changes: id, clubId, staffId, before Json?,
  after Json, createdAt. Index on (clubId, createdAt).
A club with no row has no pricing yet. Do not put default prices in code, and do not create a
row when a club is created.

Pricing function, src/lib/pricing.ts, pure and with no database access:
priceMembership(settings, ages: number[], babysitters: number) returns
{ adults, children, babysitters, totalCents } or a named problem (too_many_members,
too_many_babysitters, missing_age). A person aged childMaxAge or under is a child; older is an
adult. Unit tests for both sides of the age line, the member limit, and the babysitter limit.

API, ADMIN role only, club id always from the token and never from the body, mounted in pilot
and full modes, blocked for demo sessions like the staff routes:
- GET /api/v1/admin/settings/pricing  returns the settings or null.
- PUT /api/v1/admin/settings/pricing  validates with zod (cents as whole numbers 0 to 1,000,000;
  childMaxAge 0 to 25; maxMembers 1 to 20; babysitterLimit 0 to 5; seasonYear this year to two
  years ahead) and, in one transaction, saves the settings and writes a ClubSettingsChange row
  with the values before and after.

Frontend: a "Pricing" page under Settings in the club dashboard, ADMIN only (add the rule in
frontend/src/lib/workspaces.ts). Prices are typed in dollars and sent in cents. Show a worked
example that updates as the admin types, for instance "2 adults and 2 children: $800", using the
same rule as the server. Empty state for a club with no pricing yet. Saving shows a clear
confirmation, and leaving with unsaved changes asks first.

Integration tests: staff role refused, another club's settings never returned, change row
written, validation errors readable. Run lint, typecheck, unit and integration tests.
```

## Capture a real registration (by hand, after 4.1 is deployed to the sandbox)

The intake in 4.3 must be built from what GoHighLevel really sends, not from a guess.

1. In the Venderly workspace on the sandbox, create the club "Graylyn Crest Swim Club (test)"
   with GoHighLevel location id `xEQAAncqyDgPvGDBuBWh`, and create its webhook secret.
2. In Graylyn's sub-account create a NEW workflow, "2027 registrations to sandbox (test)".
   Do not reuse or publish the draft "New Memberships Info to AWSV2".
   - Trigger: Form Submitted, form is "Swim Club Memberships-2027 - TESTING ONLY".
   - Action: Webhook, POST to the sandbox address shown in the club panel, with the header
     `X-Webhook-Secret` set to the club's secret.
   - Publish it.
3. Submit the TESTING ONLY form with an invented family (two adults, two children) and Stripe's
   test card. Use a made-up name and an email address you own.
4. Read the stored event from `webhook_events` in `swimclub_sandbox`.
5. Save it as `tests/fixtures/graylyn-registration.json`. It holds only the invented family, but
   check that no real address or phone number slipped in.
6. Repeat once with a single adult, and save `tests/fixtures/graylyn-registration-single.json`.

Steps 2 and 3 create a workflow and test records in Graylyn's account, so they need a go-ahead.

## Prompt 4.3 — Turn a registration into a household (do not start until the fixtures exist)

```
Read CLAUDE.md and docs/integration/GHL_STRIPE_INTEGRATION.md first, then
tests/fixtures/graylyn-registration.json and graylyn-registration-single.json.

Step 4, piece 3 of 4. Before writing code, tell me which fields in the fixture hold: the contact
id, name, email, phone, address, the hidden fields "Membership Members", "Adult Count",
"Child Count" and "Calculated Total", the emergency contact, the medical notes, the amount paid,
and any order or transaction id. If the amount paid or an order id is not in the payload, stop
and tell me. Do not guess a field name.

Member list, src/lib/registrationMembers.ts, pure and unit tested:
- If "Membership Members JSON" is present and valid, use it.
- Otherwise read "Membership Members": one line per person, shaped like
  "1. Name, age 34, adult (primary/payer), 3025550100". Read each line from the right, so a comma
  inside a name still works. The phone is optional.
- A line that cannot be read makes the whole registration need review. Never drop a person.
- The words adult and child, and the three count and total fields, are kept only to compare.
  Ages decide the price.

Handler for POST /webhooks/ghl/registration, replacing the record-only behaviour from piece 1.
In one transaction:
1. If a membership already exists for this club and this order id (or, with no order id, this
   club, contact id and season year), answer 200 with its id and change nothing.
2. Load the club's ClubSettings. If there are none, keep the event, mark it FAILED with the
   reason "pricing_not_set", and answer 202.
3. expected = priceMembership(settings, ages, 0). paid = the amount from the payload, in cents.
4. Create the Membership: source "ghl_registration", tier "season-<seasonYear>", maxMembers from
   settings, paymentAmountCents = paid, ghlContactId, address, externalOrderId, submittedAt,
   paymentStatus "paid" when paid equals expected, otherwise "needs_review", and paymentData
   holding expectedCents, paidCents, the reason, and the form's own counts and total.
   Reasons: underpaid, overpaid, no_payment, unreadable_members, too_many_members, missing_age.
5. Create one Person per member with name, age, phone and isPrimary. The primary also gets the
   email, the contact id and the emergency contact. Put the medical notes where the existing
   sign-up handler puts special accommodations, and tell me where that is.
6. Mark the webhook event PROCESSED.
Always save what was received, even when it needs review. A family that paid must never get an
error back.
Answer 200 { status: "ok", data: { membershipId, paymentStatus } }.

Do not call GoHighLevel or Stripe. Do not log names, emails, phone numbers or medical text.
Do not change check-in in this piece; instead tell me every place that reads paymentStatus, so
we can decide what "needs review" means at the gate.

Tests: unit tests for the member list (JSON, text, comma in a name, missing age, nine people);
integration tests from both fixtures (paid in full, underpaid, overpaid, no payment, sent twice,
no pricing set, another club's secret). Run lint, typecheck, unit and integration tests.
```

## Prompt 4.4 — "Needs review" list (do not start until 4.3 is committed)

```
Read CLAUDE.md and docs/design/DESIGN_SYSTEM.md first.

Step 4, piece 4 of 4. Club admins see registrations whose payment did not match, and settle them.

API, ADMIN role only, club id from the token, pilot and full modes:
- GET /api/v1/admin/registrations/review
  Memberships of this club with paymentStatus "needs_review": primary member's name, number of
  members, expected, paid, difference, reason, submitted date. Oldest first.
- POST /api/v1/admin/registrations/:membershipId/resolve  { note }
  Sets paymentStatus to "paid", keeps the original numbers in paymentData, and records who did
  it, when and the note, using the existing member edit log. A note is required.
  404 for a membership of another club.

Frontend: on the Members page a "Needs review" view with a count, one row per registration,
plain-language reasons ("Paid $150 less than the price for 2 adults and 1 child"), and a
"Mark as settled" action that asks for the note. Empty state: "Nothing needs review."
Follow docs/design/reference/members.html.

Integration tests: staff role refused, other club's membership refused, note required, log row
written. Run lint, typecheck, unit and integration tests.
```
