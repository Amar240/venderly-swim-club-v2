# Step 4 — Connect Graylyn: Claude Code prompts

Goal: a family submits Graylyn's 2027 form in test mode, and the household appears in the sandbox
with the price checked. Read `docs/integration/GHL_STRIPE_INTEGRATION.md` first; it explains how
the form works and why the price must be recomputed.

Run in order: 4.1 (done), 4.2 (done), the capture (done), then 4.2b, 4.3, 4.3b, 4.4. Piece 4.5
waits for one more capture. One prompt per Claude Code turn. After each: read the diff, run the
tests, commit by hand.

Three facts about the code as it was before 4.1, which shaped 4.1 and 4.2:

- The sandbox runs with `APP_MODE=pilot`, and in pilot mode `/webhooks` is not mounted at all
  (`src/routes/index.ts`). The new registration route has to be mounted in pilot mode too.
- Today there is one webhook secret for the whole service (`WEBHOOK_SECRET`). With many clubs,
  each club needs its own, so one club's secret can never post into another club.
- The existing sign-up handler (`src/handlers/signup.ts`) reads the field names of Wedgewood's
  form. Graylyn's form sends different fields, so it gets its own route. The Wedgewood routes are
  not changed.


---

## Prompt 4.1 — A webhook secret per club, and a route that receives registrations (done)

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

## Prompt 4.2 — Pricing settings (done; reshaped by 4.2b)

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

## Capture a real registration — done 2026-12-30

A test family was submitted through the Memberships page in Stripe test mode and reached the
sandbox. The scrubbed delivery is `docs/integration/samples/registration-2027-pay-in-full.sample.json`,
and `docs/integration/GHL_STRIPE_INTEGRATION.md` explains every part of it. Two things the
capture changed:

- Graylyn's form prices by first member, additional members and a bond, not by adult and child.
  Prompt 4.2b brings Pricing settings in line.
- The delivery holds no proof of payment and no id for the submission. Prompt 4.3 therefore
  never marks anything as paid; payment confirmation is piece 4.5.

---

## Prompt 4.2b — Pricing settings follow the form

```
Read CLAUDE.md, docs/design/DESIGN_SYSTEM.md and, in docs/integration/GHL_STRIPE_INTEGRATION.md,
the sections "How the 2027 membership form sets the price" and "What a registration looks like
when it arrives".

Step 4, piece 2b. Pricing settings were built for a price per adult and a price per child.
Graylyn's real form prices differently: a price for the first member, a smaller price for each
additional member, a bond amount that depends on the membership type, and extras. Change the
settings, the pricing function and the Pricing page to that model. Nothing else reads these
prices yet; registration intake uses them in piece 3.

Before writing code, list every file that reads adultPriceCents, childPriceCents or maxMembers
from ClubSettings, or that calls priceMembership.

Database, one migration named rework_club_pricing. It touches club_settings only.
- Add: firstMemberCents Int, additionalMemberCents Int, maxAdults Int, maxChildren Int,
  ownerNowCents Int, adultAsChildFeeCents Int, membershipTypes Json.
- Fill existing rows so the new columns can be required: firstMemberCents from
  adult_price_cents, additionalMemberCents from child_price_cents, maxAdults 2, maxChildren
  greatest(max_members - 2, 0), ownerNowCents 0, adultAsChildFeeCents 0, membershipTypes '[]'.
  Leave no database default behind on the new columns.
- Make adult_price_cents, child_price_cents and max_members nullable and stop reading and
  writing them. Do NOT drop them in this piece: the old code is still running while a deploy
  applies the migration. Keep them in schema.prisma as optional fields with a comment saying
  they are unused and will be dropped in a later migration.
- club_settings_changes rows are history. Leave the old ones as they are.
Show me the migration SQL before you apply it.

Membership types. membershipTypes is a list of { name, bondCents, trial }:
- name: 1 to 80 characters after trimming. Names are unique in the list when compared with
  surrounding spaces removed, runs of spaces collapsed and case ignored. Use that same
  comparison everywhere a type is looked up by name, from one shared function.
- bondCents: whole cents, 0 to 1,000,000. trial: boolean.
- Saving needs 1 to 8 types. A row with an empty list (the filled-in old rows) means pricing is
  not finished. Export isPricingComplete(settings) and use it wherever "has pricing" is asked.

Pricing function, src/lib/pricing.ts, still pure, with the frontend copy kept in step by the
existing parity test:
priceMembership(rules, { typeName, adults, children, babysitters, ownerNow }) returns
{ totalCents, lines } or { problem }.
- total = firstMemberCents + additionalMemberCents x (adults + children - 1) + the type's
  bondCents + babysitterPriceCents x babysitters + ownerNowCents when ownerNow is true.
- lines is the breakdown in that order, each { key, cents }, with keys first_member,
  additional_members, bond, babysitter, owner_now. Leave out a line whose part does not apply.
- Problems: unknown_type, no_adult (adults below 1), too_many_adults, too_many_children,
  too_many_babysitters, owner_now_not_allowed (ownerNow with a type that is not trial).
- Counts must be whole numbers, 0 or more; anything else throws RangeError, as today.
- adultAsChildFeeCents is stored and shown but never added by this function.
- Ages are no longer an input. childMaxAge stays in the settings for intake's age check.

API. Same two routes, same rules about role, club id from the token, modes and demo sessions.
New zod schema: the cents fields 0 to 1,000,000; maxAdults 1 to 6; maxChildren 0 to 12;
childMaxAge 0 to 25; babysitterLimit 0 to 5; seasonYear as today; membershipTypes as above.
A body in the old shape gets readable validation errors, not a 500.

Frontend, the Pricing page under Settings. Group the fields:
- Season.
- Membership price: first member, each additional member.
- Household: most adults (including the person signing up), most children, oldest child age.
- Membership types: one row per type with name, bond amount and a "Trial year" checkbox; add
  and remove rows; at least one. Helper text: "Use the same names as your sign-up form.
  Registrations are matched to a type by name."
- Extras: part owner now, babysitter price, babysitters per household, fee for an adult listed
  as a child (helper text: "Shown to families. Not added to the total.").
- Guest passes: adult, child.
The worked example lets the admin pick a type, adults, children, a babysitter and, for a trial
type, part owner now, and shows the same lines and total as the server function. A club whose
types list is empty sees the form with a clear note that a membership type is needed before
registrations can be priced. Keep the unsaved-changes guard and the save confirmation.

Tests.
Unit, with Graylyn's numbers (first 61200, additional 3000, bonds 10000/10000/10000/0,
babysitter 10000, owner now 10000, 2 adults, 6 children):
- trial year, 2 adults, 2 children, 1 babysitter = 90200 (this is the sample registration)
- bond paid in full, 1 adult, no children = 61200
- trial year with part owner now adds 10000; the same on a non-trial type is a problem
- each problem, and a type name that differs only by case and spaces still matches
Integration: old-shape body refused with readable errors; type list rules (empty, nine,
duplicate names by case); change row written with before and after; another club's settings
never returned; staff role refused.
Run lint, typecheck, unit and integration tests.
```

## Prompt 4.3 — Turn a registration into a household (after 4.2b is committed)

```
Read CLAUDE.md and docs/integration/GHL_STRIPE_INTEGRATION.md first, then
docs/integration/samples/registration-2027-pay-in-full.sample.json. The sample is a real
delivery with the personal details replaced. Build from it. Do not guess a field name that is
not in it.

Step 4, piece 3. A stored registration becomes a membership with its people. The delivery holds
no proof of payment and no id for the submission, so this piece never marks anything as paid and
never makes a membership active. Payment confirmation is a later piece.

Before writing code, tell me:
1. Where src/handlers/signup.ts puts each thing it saves: the relationship values it uses, how
   it splits names, where special accommodations go. Graylyn's people should be stored the same
   way wherever that fits.
2. Every place that reads Membership.paymentStatus or Membership.status, and what the Members
   page and check-in do today with a membership whose status is INACTIVE. Do not change
   check-in or the Members page in this piece.
3. Person has a unique index on (clubId, ghlContactId). Tell me what that means for the same
   family signing up again next season. Do not solve it here.

Reading the delivery, src/lib/registrationPayload.ts, pure, zod, unit tested:
- Needed: location.id, contact_id, email, first_name and last_name (fall back to full_name),
  "Membership Type", "Membership Members", "Adult Count", "Child Count", "Calculated Total".
- Optional: phone, address1, city, state, postal_code, country, "Payment Plan", "Due Today",
  "Payment Schedule".
- Ignore every other key. The contact carries about sixty blank fields from other forms.
- "Membership Type" is the type name, followed by " + part owner now" when that was chosen.
- Money arrives as text such as "902.00". Accept only digits with an optional point and one or
  two decimals, and convert to cents from the text, never through a float.
- "Payment Schedule" is one line per payment: "2026-12-30 = 902.00".
- When a needed field is missing or malformed, report which field, never its value.

Member list, src/lib/registrationMembers.ts, pure, unit tested. One person per line. Lines are
separated by newlines, or by "; " when the text has no newline. The four shapes:
  Adult 1: <name> (paying)
  Adult <n>: <name>            or   Adult <n>: <name>, <phone>
  Child <n>: <name>, age <number>
  Babysitter: <name>
- Read each line from its ends, so a comma inside a name still works. On an adult line the
  text after the last comma is a phone only if it holds at least 7 digits and nothing but
  digits, spaces and + - ( ) . characters; otherwise it is part of the name.
- A "?" where a name or an age should be, a line in no known shape, or no "Adult 1" line makes
  the list unreadable. Return what could be read together with the problem. Never drop a
  person silently.
- Names: the last word is the last name and the rest is the first name. A one-word name is the
  first name with an empty last name. Do not borrow the payer's last name.

Database, one additive migration: Membership gets seasonYear Int? and a unique index on
(clubId, ghlContactId, seasonYear). Existing rows keep null in seasonYear; confirm the index
still allows them. Touch nothing else.

Handler for POST /webhooks/ghl/registration. The secret check and the failure limits stay
exactly as they are.
1. Store the event as RECEIVED first, as today.
2. Then process it. From here on GoHighLevel always gets the same answer as today,
   202 { status: "ok", data: { received: true } }, whatever happens. An error while processing
   marks the event FAILED with a short reason; it never loses the event and never tells the
   caller anything about memberships.
   a. The delivery cannot be read: event FAILED, "unreadable_registration: <field>".
   b. The club has no pricing, or isPricingComplete is false: event FAILED, "pricing_not_set".
      Nothing is created.
   c. A membership already exists for this club, contact and the settings' seasonYear:
      - same registration (compare a SHA-256 of the fields this piece reads, kept on the
        membership): change nothing, event PROCESSED.
      - a different one: do not change the people or the numbers. Set paymentStatus to
        "needs_review", add the reason "submitted_again" and this event's id to paymentData,
        event PROCESSED.
   d. Otherwise create the membership and its people in one transaction and mark the event
      PROCESSED. Two deliveries arriving together must end as one membership: treat the unique
      index violation as case c.

Checks. Collect every reason that applies, not only the first:
- unreadable_members
- count_mismatch: adults or children read from the list differ from "Adult Count"/"Child Count"
- unknown_membership_type, too_many_adults, too_many_children, too_many_babysitters,
  owner_now_not_allowed: the pricing problems. priceMembership returns only the first one, so
  add listPricingProblems(rules, household) beside it in src/lib/pricing.ts (and in the
  frontend copy), returning all of them in the same order, and have priceMembership return the
  first entry of that list. Intake uses the list.
- child_over_age: a child older than childMaxAge
- price_mismatch: priceMembership's total differs from "Calculated Total". Skip when there is
  no total to compare.
- plan_mismatch: "Pay in full" with "Due Today" different from "Calculated Total"; or the
  schedule's amounts do not add up to "Calculated Total"; or its first amount is not "Due Today"

The membership:
- source "ghl_registration", seasonYear from the settings, ghlContactId, the address fields,
  submittedAt = the event's receivedAt.
- tier = the membership type's name as saved in the settings, or the text from the form when
  the type is unknown.
- maxMembers = maxAdults + maxChildren. paymentAmountCents 0: nothing is confirmed as paid.
- status INACTIVE. paymentStatus "awaiting_payment" when there are no reasons, otherwise
  "needs_review".
- paymentData: { eventId, registrationHash, expectedCents, formTotalCents, dueTodayCents,
  plan, schedule: [{ date, cents }], ownerNow, formAdultCount, formChildCount, reviewReasons }.
- Do not copy the IP address, the user agent or any attribution field.

The people:
- The payer comes from the top-level first_name, last_name, email and phone, with the contact
  id and isPrimary true. The "Adult 1" line is only checked against it.
- One person for each further adult (with the phone, if given), each child (with the age) and
  the babysitter. Use the relationship values you reported in answer 1 where they fit; add
  "babysitter" if there is none.
- When the list is unreadable, create the payer only. The reason unreadable_members is already
  on the membership, and the event keeps the original text.

Do not call GoHighLevel or Stripe. Log ids and reasons only, never names, emails, phone numbers
or addresses.

Tests. Copy the sample to tests/fixtures/ and build the variants from it in the test code.
Unit: the delivery reader (the sample; each needed field missing; money text "902.00", "902",
"902.5", and refusals for "1,002.00", "-5", "9.999" and empty); the member list (the sample; an
adult without a phone; a comma inside a name; "?" for a name and for an age; the single-line
"; " form; no Adult 1; a babysitter).
Integration, with a club priced as in 4.2b's tests: the sample creates one inactive membership
awaiting payment with five people; sent twice, still one membership; sent again with another
child, needs review with "submitted_again" and the people unchanged; two at once, one
membership; price mismatch; unknown type; count mismatch; a child of 21; pricing not set, FAILED
and nothing created; unreadable delivery, FAILED; another club's secret still gets 401; the
answer body is identical in every accepted case.
Run lint, typecheck, unit and integration tests.
```

## Prompt 4.3b — Process a stored registration again (after 4.3 is committed)

```
Read CLAUDE.md first.

Step 4, piece 3b. Registrations that arrived before intake existed, or that failed because
pricing was not set, can be processed again by a Venderly admin.

- Move the processing from 4.3 into one function that takes a stored event id, so the webhook
  and this action run the same code.
- POST /api/v1/platform/clubs/:id/registration-events/:eventId/process, Venderly admins only.
  Allowed for events of that club with endpoint "registration" and status RECEIVED or FAILED.
  It runs the same processing, writes a platform audit row "club.registration_event.processed"
  with the event id and the outcome, and returns the event's new status and reason. 404 for an
  event of another club. Processing an event twice must not create a second membership.
- In the "Registrations received" list, show each event's status and reason, and a "Process
  again" action on RECEIVED and FAILED rows.

Integration tests: not a Venderly admin refused; other club's event 404; a RECEIVED event
becomes a membership; a pricing_not_set event succeeds once pricing is saved; processing twice
creates one membership; audit row written. Run lint, typecheck, unit and integration tests.
```

## Prompt 4.4 — "Needs review" list (after 4.3 is committed)

```
Read CLAUDE.md and docs/design/DESIGN_SYSTEM.md first.

Step 4, piece 4. Club admins see registrations that did not add up, and settle them.

API, ADMIN role only, club id from the token, pilot and full modes:
- GET /api/v1/admin/registrations/review
  Memberships of this club with paymentStatus "needs_review": the payer's name, the membership
  type, how many adults and children, the price we expected, the form's total, the reasons, the
  submitted date. Oldest first.
- POST /api/v1/admin/registrations/:membershipId/resolve  { note }
  Sets paymentStatus back to "awaiting_payment", or to "paid" if paymentData already shows a
  confirmed payment. Keeps the reasons and the original numbers in paymentData, and records who
  did it, when and the note, using the existing member edit log. A note is required. It does
  not change the membership's status. 404 for a membership of another club.

Frontend: on the Members page a "Needs review" view with a count and one row per registration.
Each reason in plain words, for example "The form charged $902, but your prices come to $932",
"This family signed up a second time with different details", "A child is listed as 21".
A "Mark as settled" action asks for the note. Empty state: "Nothing needs review."
Follow docs/design/reference/members.html.

Labels. Today the Members page shows every INACTIVE membership as "Expired" in red, and the
member details show a red "INACTIVE" badge. A registration that is waiting is not expired. For a
membership with source "ghl_registration" show "Awaiting payment" or "Needs review" from its
paymentStatus, in a neutral colour, on the Members page and in the member details. Tell me
which counts ("New members today", the weekly email, Venderly's club membership count) include
these households, and do not change those counts in this piece.

Integration tests: staff role refused, other club's membership refused, note required, log row
written, status untouched. Run lint, typecheck, unit and integration tests.
```

## Prompt 4.5a — Connect a club to GoHighLevel's API (after 4.4 is committed)

Read `docs/integration/DATA_SOURCES_AND_FEATURES.md` for why. This piece needs no real token to
build: every test uses a stand-in for GoHighLevel.

```
Read CLAUDE.md, docs/integration/DATA_SOURCES_AND_FEATURES.md and docs/design/DESIGN_SYSTEM.md first.

Step 4, piece 5a. A Venderly admin stores a club's GoHighLevel Private Integration token, and the
app can use it to ask GoHighLevel questions. Nothing reads payments yet; that is piece 5b.

Before writing code, open HighLevel's API documentation for "List Transactions"
(GET /payments/transactions) and "Get Forms Submissions" (GET /forms/submissions) and tell me
the exact required query parameters of each. Do not guess a parameter. If you cannot reach the
documentation, stop and say so.

Storing the token.
- One additive migration: model ClubIntegration, table club_integrations: id, clubId, provider
  (text, "ghl" for now), unique on (clubId, provider), ciphertext, iv, authTag (all text,
  base64), keyVersion Int, tokenLast4, setByStaffId, setAt, lastCheckedAt DateTime?,
  lastCheckResult Json?. onDelete Cascade from Club.
- src/lib/secretBox.ts: AES-256-GCM. The key comes from the environment variable
  INTEGRATION_ENCRYPTION_KEY (32 random bytes, base64). Bind each secret to its club and
  provider with additional authenticated data, so a row copied to another club cannot be opened.
  keyVersion is 1 for now and is stored so the key can be rotated later.
- When INTEGRATION_ENCRYPTION_KEY is missing or not 32 bytes, the server still starts, the
  connection routes answer 503 INTEGRATIONS_NOT_CONFIGURED with a plain message, and one warning
  is logged at start. Add the variable to .env.example with a note on how to generate it. Never
  put a real key in the repo.
- The token is never returned by any route, never logged, never put in an error message or an
  audit row. Only tokenLast4 and setAt may be shown.

GoHighLevel client, src/lib/ghlClient.ts, the only place that calls GoHighLevel:
- Base https://services.leadconnectorhq.com, header Version: 2021-07-28, bearer token.
- 10 second timeout. Retries on 429 and 5xx, at most 3 tries, with backoff that honours
  Retry-After. No retry on other 4xx.
- Errors are named: unauthorized (401), missing_scope (403), rate_limited, unavailable,
  bad_response. Log the name, the path and the status only, never the token or a response body.
- The fetch function is injected, so tests never touch the network.

API, Venderly admins only, in src/routes/platform.ts beside the webhook secret routes:
- PUT /api/v1/platform/clubs/:id/ghl-token  { token }
  The token is 20 to 300 characters with no spaces. Saves it encrypted, replacing any earlier
  one, and writes the audit row "club.ghl_token.set" with tokenLast4 only.
- DELETE /api/v1/platform/clubs/:id/ghl-token  removes it. Audit row "club.ghl_token.removed".
- POST /api/v1/platform/clubs/:id/ghl-token/test
  Needs the club's ghlLocationId and a stored token. Makes one small read of transactions and
  one of form submissions (limit 1 each) and answers which worked:
  { payments: "ok" | "missing_scope" | "unauthorized" | "unavailable", forms: the same }.
  It returns no data from GoHighLevel, only these results. Saves them with the time in
  lastCheckResult and lastCheckedAt. Audit row "club.ghl_token.tested" with the results.
- The club list and club panel data gain: ghlToken: { isSet, tokenLast4, setAt, lastCheckedAt,
  lastCheckResult } and nothing else about the token.
- 404 for the internal club and for unknown clubs, as the other platform routes do.

Frontend, in the club panel's "GoHighLevel connection" section, under the webhook secret:
- "API token": "Not set", or "Set Dec 31 · ends in ab12".
- "Set token" / "Replace token" opens a dialog with one password-type field (autocomplete off,
  no spellcheck) and the text "Create a Private Integration in the club's GoHighLevel
  sub-account and paste its token here. It is stored encrypted and never shown again."
- "Test connection" shows two lines: "Can read payments" and "Can read form submissions", each
  with a plain result and, for a missing scope, which scope to add
  (payments/transactions.readonly, forms.readonly).
- "Remove token" asks first.

Tests.
Unit: secretBox round trip; a secret opened with another club's id fails; a tampered ciphertext
fails; a wrong-size key is refused. ghlClient: headers sent, timeout, retry on 429 with
Retry-After, no retry on 401, error names, and that no log line contains the token.
Integration: not a Venderly admin refused; token never present in any response body or audit
row; replace and remove; test route results for ok, 401 and 403 from a stand-in; 503 when the
key is not configured; internal club 404.
Run lint, typecheck, unit and integration tests. Do not commit, push or deploy.
```

## Prompt 4.5b-sample — Fetch one test-mode payment to design from (after 4.5a is deployed)

```
Read CLAUDE.md and docs/integration/DATA_SOURCES_AND_FEATURES.md first.

Step 4, piece 5b-sample. Payment confirmation has to be built from what GoHighLevel really
returns, so a Venderly admin can fetch the transactions of one contact, in test mode only.

GoHighLevel client: add listTransactionsForContact(locationId, contactId), which calls
GET /payments/transactions with altId, altType=location, contactId and limit=10 and returns the
parsed body. Before writing it, confirm in HighLevel's documentation that contactId is a real
query parameter of that call. If it is not, stop and tell me.

Route, Venderly admins only:
POST /api/v1/platform/clubs/:id/ghl-token/sample-transactions  { contactId }
- contactId is 10 to 40 letters and digits.
- Needs the club's ghlLocationId and stored token; the same errors as the test route otherwise.
- Find the list of transactions in the body. If any item is not clearly test mode (its liveMode
  is anything other than false or "false", or the field is missing), return nothing from
  GoHighLevel and answer 409 LIVE_PAYMENTS_PRESENT: "This contact has live payments. Samples can
  only be taken from a test contact."
- Otherwise return the body as GoHighLevel sent it, with Cache-Control: no-store.
- Nothing from the body is saved or logged. Audit row "club.ghl_token.sampled" with the contact
  id and the number of transactions.

Frontend, in the API token box: "Fetch test payments" opens a small dialog asking for a contact
id, with the text "Use a test contact only. The result may hold a name and an email." On
success it offers the JSON as a download, like the registration viewer does. Show the 409
message as it is.

Tests with a stand-in: all test mode returns the body; one live item returns 409 and no data; a
missing liveMode returns 409; not a Venderly admin refused; nothing saved; audit row written.
Run lint, typecheck, unit and integration tests. Do not commit, push or deploy.
```

## What a real payment looks like (sampled 2026-12-31)

`docs/integration/samples/transactions-test-contact.sample.json` is what
`GET /payments/transactions?contactId=...` returned for the test family, scrubbed. What it shows:

- `amount` is in dollars as a number (902). `chargeSnapshot.amount_received` is the same payment
  in cents (90200).
- `status` is "succeeded" or "failed". `liveMode` is a boolean. `amountRefunded` is in dollars.
- A form payment has `entitySourceType` "form", `entitySourceId` = the form's id, and
  `entitySourceMeta.submissionId` = the id of the form submission.
- `chargeId` is Stripe's payment intent id. `createdAt` is within a minute before our webhook
  arrived for the same registration.
- One contact can have several payments: this one has three paid and one failed.
- `chargeSnapshot` is Stripe's whole payment object: card fingerprint, last four digits, billing
  name, email and phone, a receipt link and a client secret. So is `ipAddress`. None of that may
  be stored or logged.

## Prompt 4.5b — Confirm the payment and make the household active

```
Read CLAUDE.md, docs/integration/DATA_SOURCES_AND_FEATURES.md and the section "What a real
payment looks like" in docs/build/STEP4_GRAYLYN_INTAKE_PROMPTS.md, then
docs/integration/samples/transactions-test-contact.sample.json. Build from that sample. Do not
guess a field that is not in it.

Step 4, piece 5b. The app finds a household's payment in GoHighLevel, records it, and only then
marks the household paid and active.

Before writing code, tell me how the existing timed jobs (autoSignout, webhookCleanup,
emailDigest) are started and switched off, and whether anything stops two server instances
running the same job at once.

Database, one additive migration: model MembershipPayment, table membership_payments:
id, clubId, membershipId, provider (text, "ghl"), transactionId, amountCents Int, currency,
refundedCents Int default 0, liveMode Boolean, paidAt DateTime, chargeId String?,
submissionId String?, source (text: "auto" or "manual"), confirmedByStaffId String?, createdAt.
Unique on (clubId, provider, transactionId), so one payment can never confirm two households.
Index on (clubId, membershipId). Relations to Club and Membership with onDelete Cascade.

Reading a transaction, src/lib/ghlTransactions.ts, pure, zod, unit tested:
- Keep only: _id, contactId, amount, currency, status, liveMode, entitySourceType,
  entitySourceId, entitySourceMeta.submissionId, chargeId, createdAt, amountRefunded, and
  chargeSnapshot.amount_received. Everything else is dropped at once and is never stored,
  logged or returned. In particular nothing else from chargeSnapshot, and never ipAddress.
- Dollars to cents from the number without float error (round to the nearest cent). When
  chargeSnapshot.amount_received is present and differs from that, the transaction is unreadable.
- An item that cannot be read is skipped and counted, not fatal.

GoHighLevel client: listTransactionsForContact gains limit 50.

Which mode counts. New environment variable GHL_PAYMENT_MODE, "live" or "test". Missing or
anything else means "live". In "live" only transactions with liveMode true count; in "test" only
liveMode false. Add it to .env.example with a note that the sandbox uses "test". A test payment
must never activate a household where the mode is live.

Finding the payment, src/services/paymentConfirmation.ts, confirmPayment(membershipId, by):
1. Only for memberships with source "ghl_registration" that have no MembershipPayment yet.
   Outcome "already_confirmed" otherwise.
2. The club needs a ghlLocationId and a stored token: outcome "not_connected" otherwise.
3. Fetch the contact's transactions. A GhlError gives the outcome "ghl_unavailable" (or
   "ghl_unauthorized"); nothing changes.
4. Candidates are transactions that: belong to this contact; are in the mode that counts; have
   entitySourceType "form"; have currency usd; were created between 15 minutes before and 10
   minutes after the membership's submittedAt; and are not already in membership_payments.
   (In the sample the payment was created under a minute before the webhook arrived.)
5. Decide:
   - exactly one succeeded candidate whose cents equal paymentData.dueTodayCents (or
     formTotalCents when dueTodayCents is null) and with nothing refunded: confirm it.
   - one succeeded candidate with another amount: outcome "amount_differs". Add the review
     reason "payment_amount_differs", save the paid cents under paymentData.observedPaidCents,
     set paymentStatus "needs_review".
   - several succeeded candidates: outcome "several_payments", reason "several_payments",
     needs_review.
   - a matching candidate that is refunded in part or in full: outcome "refunded", reason
     "payment_refunded", needs_review.
   - none succeeded: outcome "not_found". Nothing changes.
6. Confirming, in one transaction with the membership row locked:
   - create the MembershipPayment (source "auto", or "manual" with the staff id when a person
     asked);
   - set paymentAmountCents, externalOrderId = the transaction id, stripePaymentIntentId = the
     chargeId when it starts with "pi_";
   - set paymentData.confirmedPayment = { transactionId, amountCents, paidAt };
   - when paymentStatus is "awaiting_payment": set it to "paid" and status ACTIVE. When it is
     "needs_review": leave both; settling it later finishes the job.
   A unique violation means another run confirmed it first: outcome "already_confirmed".
7. Log the membership id, the outcome and counts only.

Settling (from 4.4): when settling ends at "paid", also set the membership's status to ACTIVE,
in the same transaction. Update its test.

When it runs:
- After intake creates a household, start confirmPayment without waiting for it, so
  GoHighLevel's webhook still gets its answer at once. A failure there is only logged.
- A timed job every 10 minutes, built and switched off the same way as the existing jobs you
  described, with DISABLE_PAYMENT_CONFIRMATION: households awaiting payment or needing review,
  with no MembershipPayment, submitted in the last 14 days, oldest first, at most 25 a run, one
  at a time. Two instances must not run it together.
- Club admins: POST /api/v1/admin/registrations/:membershipId/check-payment, ADMIN only, club
  from the token, pilot and full modes. Runs confirmPayment and returns { outcome,
  paymentStatus }. 404 for another club's membership.

Frontend:
- Member details for a "ghl_registration" household: "Paid $902.00 on Dec 30" when confirmed.
  While awaiting payment, a "Check payment" button that shows the outcome in plain words:
  "Payment found. This household is now active.", "No payment found yet.", "GoHighLevel is not
  connected for this club. Ask Venderly.", "GoHighLevel could not be reached. Try again."
- Members page: a confirmed, active household shows as any active member does.
- Needs review: plain words for the three new reasons, for example "Paid $700.00, but $902.00
  was due", "More than one payment was found for this sign-up", "This payment was refunded".

Tests, with a stand-in for GoHighLevel built from the sample.
Unit: the reader (dollars to cents for 902, 49.99 and 0.1; the cents cross-check; an unreadable
item skipped; that nothing outside the kept list survives).
Integration, with submittedAt set to 2026-12-31T03:40:30Z: the sample confirms the 902
household and makes it active; the 932 payment (21 minutes earlier) and the 700 payments (hours
earlier) are outside the window and ignored; test payments ignored in live mode and live
ones in test mode; amount differs; two in the window; refunded; failed only; needs_review stays
inactive until settled, then becomes active; the same transaction cannot confirm a second
household; not connected; GoHighLevel down changes nothing; the job respects its off switch and
its limit of 25; check-payment refused for staff and for another club; no test finds an email,
a card detail or an IP address in the database or the logs.
Run lint, typecheck, unit and integration tests. Do not commit, push or deploy.
```
