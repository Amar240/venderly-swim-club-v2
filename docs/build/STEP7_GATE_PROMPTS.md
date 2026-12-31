# Step 7 — The gate: Claude Code prompts

Goal: a lifeguard signs in once on the gate tablet, scans a member's QR pass, sees the household
and whether it may enter, and checks people in. A household that has not paid is stopped with a
clear reason.

## How this fits the three screens

Splash Manager has one backend and three screens: the Venderly admin, the club dashboard (office
and gate), and later the member site (`my-graylyn-preview`). The member site is not connected in
this step, but what we build here is shaped so it plugs in without rework:

- The member site shows a QR code for **each person** (`Pass = { id, name, code }`). So passes
  are per person, and the QR code holds only an opaque code.
- Showing a pass to a family is the member site's job. This step builds no public page. Until
  the member site is connected, the office shows or prints passes from the club dashboard.
- The member site never talks to GoHighLevel or Stripe. It will ask this backend.

## What already exists and must keep working for Wedgewood

Staff sign in with a PIN at `/login/:clubSlug`. The Today and Members pages search for a member
and check them in one at a time (`manualCheckin` in `src/handlers/dashboard.ts`, source
`staff_manual`). It refuses a membership that is not ACTIVE, a person already in the pool, and a
household over its own size. Since Step 4, a Graylyn household becomes ACTIVE only when its
payment is confirmed. Wedgewood's QR form flow and its webhooks are not touched.

Run one prompt per Claude Code turn. After each: read the diff, run the tests, commit by hand.

Later pieces, not written yet: guest passes as single passes with a code, child and adult (7.2);
a tablet paired to the club with Poolside mode and a manager PIN (7.3); check-in that survives a
short network drop (7.4).

---

## Prompt 7.1 — A QR pass for every member, scanned at the gate

```
Read CLAUDE.md, docs/design/DESIGN_SYSTEM.md and the top of docs/build/STEP7_GATE_PROMPTS.md
first, then src/handlers/dashboard.ts and the Today and Members pages.

Step 7, piece 1. Every person on a household gets a pass with a QR code. Pool staff scan it on
the gate tablet, see the household, and check people in. There is no public page in this piece.

Libraries: use the ones you proposed for drawing and for reading QR codes. Read with the
browser's own BarcodeDetector when it exists and fall back to the library. QR codes are drawn
in the browser; a pass code is never sent to any outside service. Name the libraries and their
versions at the top of your report.

The pass.
- One additive migration: model PersonPass, table person_passes: id, clubId, personId (unique:
  one current pass per person), tokenHash (unique), ciphertext, iv, authTag, keyVersion,
  createdAt, replacedAt DateTime?. onDelete Cascade from Club and Person.
- The code is "SM1." followed by 24 random bytes in base64url. The QR code holds exactly that
  text. Look-ups use the SHA-256 hash of the code. The code itself is kept sealed with
  src/lib/secretBox.ts (owner: the club and "pass"), so the same pass can be shown again. It is
  never logged and never put in an audit or edit-log row.
- A pass is created the first time it is asked for. Replacing a pass writes a new code into the
  same row; the old code stops working at once.
- When INTEGRATION_ENCRYPTION_KEY is not usable, the pass routes answer 503 with a plain
  message, as the token routes do.

Kind of member. One shared function, used by the server and the screens, says whether a person
of a "ghl_registration" household is an adult, a child or a babysitter: relationship
"babysitter" is a babysitter; a person with an age is a child; everyone else is an adult. Other
households keep the labels they have today.

For club admins, ADMIN only, club from the token, pilot and full modes, Cache-Control no-store:
- GET /api/v1/admin/memberships/:membershipId/passes
  Creates any missing passes and returns, for each active person, { id, name, kind, code }.
  This is the shape the member site expects.
- POST /api/v1/admin/persons/:personId/pass/replace
  Returns the new pass. Writes a member edit log row (no code in it).
- 404 for a household or person of another club.
- Screen: in the member details, "Passes" opens a sheet with one card per person: name, kind
  and a large QR code. "Print passes" gives a clean print layout, a card per person with the
  club name, the season, the name and the code, and nothing else. "Replace" per person asks
  first and says the old pass stops working.

At the gate, for signed-in staff and admins of the same club:
- POST /api/v1/dashboard/pass/lookup  { code }
  Returns the household: its name, whether it may enter and, when it may not, one plain reason
  ("Awaiting payment", "Needs review by the office", "Membership not active"), the id of the
  person whose pass it is, and each active person (id, first and last name, kind, whether they
  are in the pool now). An unknown code, a replaced one and a pass of another club all get the
  same 404. Count failed look-ups with the existing limits (a new scope, keyed by the staff
  member, 60 per 15 minutes).
- POST /api/v1/dashboard/checkin/household  { membershipId, personIds }
  Checks those people in together, all or none, with source "gate_scan" and no guests. Move the
  checks manualCheckin makes into one shared function and use it for both, so the two can never
  disagree, and run them inside one database transaction with the membership row locked.
  manualCheckin's behaviour and messages must not change.
- Screen: a "Scan pass" button on the Today page opens the camera and reads a QR code. It
  shows the household with a tick box per person. The person whose pass was scanned is ticked;
  "Whole family" ticks everyone who is not already in the pool. One "Check in" button. A
  household that may not enter shows its reason in place of the button. If the camera is
  refused or missing, the same dialog accepts a typed or pasted code, and name search still
  works as today. After a check-in the scanner is ready for the next person without a reload.
  It has to work on an iPad in Safari and on an Android tablet in Chrome, outdoors: large
  targets, high contrast.

Two small fixes on screens this piece touches:
- Member details show "Adult", "Child, 12" or "Babysitter" from the shared function, not the
  raw words self and family_member.
- The "Check In" button in member details is not offered for a household that may not enter;
  the reason is shown in its place.

Tests. Unit: the code and hash helpers; the kind of member; reading a pasted code with spaces
around it. Integration: passes are created once and returned unchanged the next time; a
replaced pass stops working and the new one works; the code never appears in a log line or an
edit-log row; unknown, replaced and other-club codes are indistinguishable; failed look-ups are
limited; look-up for active, awaiting payment and needs review; household check-in is all or
none, refuses a person of another household, refuses someone already in the pool, and leaves
manualCheckin's existing tests passing unchanged; staff of another club refused; admin-only
routes refuse staff; 503 without the key.
Run lint, typecheck, unit and integration tests. Do not commit, push or deploy.
```

## Prompt 7.1b — Sign everyone out overnight in every mode (after 7.1 is committed)

```
Read CLAUDE.md first, then src/server.ts, src/lib/autoSignout.ts and
src/lib/paymentConfirmationJob.ts.

Step 7, piece 1b. The nightly sign-out starts only in full mode. In pilot mode nobody is signed
out overnight, so a member who was not signed out cannot be checked in the next day.

- Start the nightly sign-out in pilot and full modes, never in demo. DISABLE_AUTO_SIGNOUT=true
  still switches it off.
- Give it the same Postgres lock the payment check uses, so two instances never run it together.
- Tell me whether it signs out every club at the same time of day, and in which time zone.
  Do not change that in this piece.
- Do the same two things for the registration clean-up job, and give the weekly email the lock
  without changing which modes it runs in.

Tests: started in pilot and full, not in demo; the off switch; a second run skips while the lock
is held. Run lint, typecheck, unit and integration tests. Do not commit, push or deploy.
```
