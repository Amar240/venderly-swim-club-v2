# Step 7 — The gate: Claude Code prompts

Goal: a lifeguard signs in once on the gate tablet, scans a family's QR pass, sees who is on the
membership and whether they may enter, and checks them in. A household that has not paid is
stopped with a clear reason.

What already exists and must keep working for Wedgewood: staff sign in with a PIN at
`/login/:clubSlug`; the Today and Members pages search for a member and check them in by hand
(`src/handlers/dashboard.ts`); a membership that is not ACTIVE is refused. Since Step 4, a
Graylyn household becomes ACTIVE only when its payment is confirmed.

Run one prompt per Claude Code turn. After each: read the diff, run the tests, commit by hand.

Later pieces of this step, not written yet: guest passes for Graylyn (7.2), a tablet paired to
the club with Poolside mode and a manager PIN (7.3), and check-in that survives a short network
drop (7.4). The agreed design for those is in "Planned for the Check-in step" at the end of
`STEP1_VENDERLY_ADMIN_PROMPTS.md`.

---

## Prompt 7.1 — A QR pass for every household, scanned at the gate

```
Read CLAUDE.md and docs/design/DESIGN_SYSTEM.md first, then src/handlers/dashboard.ts and the
Today and Members pages.

Step 7, piece 1. Every household gets a pass with a QR code. Pool staff scan it on the gate
tablet, see the household, and check people in. Nothing here changes Wedgewood's existing QR
form flow or its webhooks.

Before writing code, tell me:
1. How manualCheckin works today: what it needs, what it refuses and with which messages, how
   guests and the capacity limit are handled, and whether it can check in several people of one
   household in one call.
2. Which values CheckinEvent.source takes today.
3. Which well-kept libraries you would use to draw a QR code and to read one from the tablet's
   camera in Safari on an iPad and Chrome on Android, and why. Nothing unmaintained.

The pass.
- One additive migration: model MembershipPass, table membership_passes: id, clubId,
  membershipId (unique: one current pass per household), tokenHash (unique), ciphertext, iv,
  authTag, keyVersion, createdAt, revokedAt DateTime?. onDelete Cascade from Club and Membership.
- The token is 32 random bytes, base64url. Look-ups use its SHA-256 hash. The token itself is
  kept sealed with src/lib/secretBox.ts (owner: the club and "pass"), so an admin can show the
  same pass again. It is never logged.
- A pass is created the first time it is asked for. "Replace pass" revokes the old one and
  makes a new one; the old QR code stops working at once.
- When INTEGRATION_ENCRYPTION_KEY is not usable, pass routes answer 503 with a plain message,
  as the token routes do.

The pass page, public, no sign-in: GET /pass/:token in the web app, backed by
GET /api/v1/passes/:token.
- Shows the club's name, the season, the household name, each person's first name, and one
  status line: "Active" or "Not active yet". Under it, a large QR code of this page's own
  address. Nothing else: no email, phone, age, address, payment or membership type.
- Unknown and revoked tokens get the same 404 page. Limit failed look-ups per address with the
  existing sign-in limits (a new scope, 30 per 15 minutes). Send Cache-Control: no-store and a
  noindex header. Mount it in pilot and full modes.
- It must be easy to read on a phone at arm's length and in sunlight: large code, high
  contrast, no decoration.

For club admins, in the member details of a household: "Show pass" opens the pass (link, QR
code, "Copy link", "Print"), and "Replace pass" asks first. ADMIN only, club from the token:
GET and POST /api/v1/admin/memberships/:membershipId/pass. Write a member edit log row when a
pass is replaced.

At the gate, for signed-in staff and admins of the same club:
- POST /api/v1/dashboard/pass/lookup  { code }  where code is the token or the whole pass
  address. Returns the household: name, each person (id, first and last name, the kind of
  member, whether they are in the pool now), whether the household may enter, and when it may
  not, one plain reason: "Awaiting payment", "Needs review by the office", "Membership not
  active". A pass of another club, an unknown one and a revoked one all get the same 404.
- Checking in uses the existing check-in code. If it takes one person per call today, add a
  call that takes a household and a list of its people and checks them in together, all or
  none, with source "gate_scan". Keep every existing rule: inactive refused, capacity, no
  double check-in.
- Frontend: a "Scan pass" button on the Today page opens the camera, reads a QR code, and
  shows the household with a tick box per person, everyone not already in the pool ticked, and
  one "Check in" button. A household that may not enter shows its reason in place of the
  button. If the camera is refused or missing, the same dialog accepts a pasted or typed code,
  and name search still works as today. After a check-in the scanner is ready for the next
  family without a reload.

Two small fixes on screens this piece touches:
- Member details show "Adult", "Child" (with the age) or "Babysitter" for Graylyn's people, not
  the raw words self and family_member. Tell me how you tell an adult from a child here.
- The "Check In" button in member details is not offered for a household that may not enter;
  the reason is shown in its place.

Tests. Unit: token and hash helpers; the look-up of a pasted address or a bare token.
Integration: a pass is created once and shown again unchanged; replaced passes stop working;
the public page never returns an email, phone, age or address; unknown, revoked and other-club
tokens are indistinguishable; failed look-ups are limited; gate look-up for active, awaiting
payment and needs review; household check-in is all or none and respects capacity; staff of
another club refused; admin-only routes refuse staff; 503 without the key.
Run lint, typecheck, unit and integration tests. Do not commit, push or deploy.
```
