# Step 1 — Venderly Admin: Claude Code prompts

Run these in order (1, 2, 3, 4, 4b, 5a, 5, 5b, 6, then 5c), one per Claude Code session turn. After each one: read the diff, run the
commit commands yourself, then move to the next. `CLAUDE.md` holds the standing rules, so the
prompts stay short.

---

## Prompt 1 — Database: platform-admin flag + audit table

```
Read CLAUDE.md and GRAYLYN_PLATFORM_ARCHITECTURE.md first.

Piece 1 of 5: database only. No route, middleware or frontend changes.

In prisma/schema.prisma:
1. Add to model Staff: isPlatformAdmin Boolean @default(false) @map("is_platform_admin").
2. Add model PlatformAuditLog mapped to "platform_audit_logs": id (uuid), actorStaffId (String,
   relation to Staff, onDelete: Restrict), action (String), targetType (String), targetId (String),
   metadata (Json?), createdAt (now). Index on actorStaffId and on createdAt.

Create ONE new migration for both changes, named add_platform_admin_and_audit_log. Use
`prisma migrate dev --create-only` if a local database is configured; otherwise hand-write the
SQL in the same style as the existing folders in prisma/migrations. Do not edit old migrations.
The migration must be additive: existing rows get is_platform_admin = false.

Then run `npx prisma generate` and `npx tsc --noEmit`, and run `npm test`.
Show me the migration SQL and explain what each statement does.
```

## Prompt 2 — Token: carry the flag in the login token

```
Read CLAUDE.md first. Piece 2 of 5: token only.

Follow the existing `demoAdmin` pattern exactly:
1. src/types: add optional `platformAdmin?: boolean` to AuthenticatedStaff and JwtPayload.
2. src/lib/staffTokens.ts: accept `platformAdmin` in options; include the claim only when true.
3. src/middleware/jwtAuth.ts: accept `platformAdmin: z.literal(true).optional()` and copy it to
   res.locals.staff.
4. src/routes/auth.ts: select isPlatformAdmin on the staff lookup, pass it to signStaffToken, and
   return `platformAdmin: true` in the staff object of the login response only when true.
   A demo admin must never receive the claim, even if the flag is set.

Add unit tests beside tests/middleware/jwtAuth.test.ts: token with the claim is accepted and
exposed; token without it behaves exactly as before; `platformAdmin: false` or any non-true value
is rejected by the schema. Run typecheck and tests.
```

## Prompt 3 — Guard: platformAuth middleware

```
Read CLAUDE.md first. Piece 3 of 5: middleware only.

Create src/middleware/platformAuth.ts, modelled on adminAuth.ts. It runs after jwtAuth and must:
1. Reject with 403 PLATFORM_ADMIN_REQUIRED unless res.locals.staff.platformAdmin === true.
2. Reject demo admins (demoAdmin === true) with the same 403.
3. Re-check the database: load the staff row by id and require isActive === true and
   isPlatformAdmin === true. This makes revoking the flag effective immediately instead of
   waiting for the token to expire. On failure return the same 403 (do not reveal which check failed).

Add tests/middleware/platformAuth.test.ts covering: allowed; missing claim; demo admin;
flag revoked in DB; inactive staff. Mock prisma the way the existing middleware tests do.
Run typecheck and tests.
```

## Prompt 4 — API: list clubs, create a club, invite its admin

```
Read CLAUDE.md and the "Roles & auth" section of GRAYLYN_PLATFORM_ARCHITECTURE.md first.
Piece 4: platform API only, no frontend.

Create src/handlers/platform.ts and src/routes/platform.ts. Router uses jwtAuth then platformAuth.
Mount it at /api/v1/platform in src/routes/index.ts for BOTH the "pilot" mode and the default
(full) mode. Do not mount it in "demo" mode. Match how src/routes/apiV1.ts mounts routers.

GET /clubs
- Every club: id, name, slug, isActive, createdAt, staffCount, membershipCount.
- Exclude demo clubs (clubs linked to a Prospect): read the schema for the correct relation.
- Order by createdAt desc.

POST /clubs
- Body (zod): name (2-100 chars), slug (lowercase letters, digits, hyphens, 3-50 chars),
  adminName (2-100), adminEmail (valid email, lowercased and trimmed), ghlLocationId (optional),
  maxCapacity (optional int 1-5000).
- 409 CLUB_SLUG_TAKEN / STAFF_EMAIL_TAKEN / GHL_LOCATION_TAKEN on unique conflicts. Handle Prisma
  P2002; do not rely on check-then-insert.
- In ONE transaction: create the Club; create its first Staff (role ADMIN, isPlatformAdmin false);
  write a PlatformAuditLog row (action "club.create", targetType "club", targetId, metadata with
  slug and admin email only).
- Club admins sign in with an emailed code (Piece 4b), so this admin gets NO PIN. The existing
  password_hash column is the legacy PIN hash and is NOT NULL: store a bcrypt hash of 32 random
  bytes in it, so no PIN can ever match, and say so in a one-line comment. Never return or log it.
- After the transaction commits, send the invite email. If sending fails the club still exists:
  respond 201 with inviteSent: false so the UI can offer "Resend invite". Never roll back a club
  because an email failed.
- Response 201: the club, the admin (id, name, email) and inviteSent. No secrets of any kind.

POST /clubs/:id/admins
- Invite another admin to an existing club (body: adminName, adminEmail). Same rules as above.
  Audit action "club.admin_invite". A club should always be able to have two or more admins.

POST /clubs/:id/admins/:staffId/resend-invite
- Re-send the invite. At most 3 per hour per staff member (429 after that). Audit it.

Mailer
- New src/lib/mailer.ts exporting sendMail({ to, subject, text, html }). Read src/lib/emailDigest.ts
  and reuse its SES client, configuration and from-address; do not add a new email dependency.
- It must be replaceable in tests. No test may send a real email.
- Invite email: short and plain. Who invited them, the club name, what Splash Manager is in one
  line, and a link to the app's login page built from a base-URL env var. No personal data and no
  token in the URL. Tell me which env vars the mailer needs and whether they already exist.

Tests
- Unit: body schemas; mailer is called with the right recipient; email failure still returns 201
  with inviteSent false.
- Integration (tests/integration/platform.test.ts, following adminStaff.test.ts): non-platform
  admin gets 403 on every route; list excludes demo clubs; create makes club + admin + audit row;
  duplicate slug returns 409 and creates nothing; the new admin cannot log in with any PIN;
  resend is rate limited.
Run typecheck, `npm test` and `npm run test:integration` (read TESTING.md). Tell me clearly if
integration tests could not run.
```

## Prompt 4b — Admin sign-in by emailed code

```
Read CLAUDE.md and the "Roles & auth" section of GRAYLYN_PLATFORM_ARCHITECTURE.md first.
Piece 4b: sign-in for admins. Backend plus the login screen. Poolside staff PIN login stays
exactly as it is today; device pairing and Poolside mode are a later step, do not build them.

Why: club admins are volunteers who sign in a few times a week, so they get a one-time code by
email, no password. Venderly admins can reach every club, so they need a password AND a code.

Database: ONE additive migration, add_login_codes_and_account_password
- model LoginCode -> "login_codes": id (uuid), staffId (relation to Staff, onDelete Cascade),
  codeHash, expiresAt, consumedAt (optional), attempts (Int, default 0), createdAt.
  Index on staffId and on expiresAt.
- Staff: accountPasswordHash String? @map("account_password_hash"). This is a real password, used
  only by platform admins. Do not touch or reuse password_hash (legacy PIN).

Backend: src/routes/auth.ts and a new src/lib/loginCodes.ts
- POST /auth/email/request { email }
  - Always respond 200 with the same body, whether or not the email exists (no account enumeration).
  - Only for active staff in an active club who are ADMIN or a platform admin, and never for a
    demo account: invalidate their earlier unused codes, create a 6-digit code with
    crypto.randomInt, store only HMAC-SHA256(code) keyed with env LOGIN_CODE_SECRET, expiry
    10 minutes, and email it with the mailer from Piece 4.
  - Rate limit: 3 requests per email and 10 per IP per 15 minutes (follow
    src/middleware/demoRateLimit.ts).
- POST /auth/email/verify { email, code }
  - Use the newest unused, unexpired code. Count the attempt BEFORE comparing; after 5 attempts
    the code is dead. Compare with crypto.timingSafeEqual. Any failure returns the same 401.
  - Club admin: on success mark the code used and issue the normal staff token.
  - Platform admin with no accountPasswordHash yet: do not issue a session. Return
    { passwordSetupRequired: true, setupToken } where setupToken is a 10-minute JWT with a
    dedicated purpose claim that jwtAuth rejects as a session.
  - Platform admin with a password: the code alone is not enough. On a correct code, mark it used
    and return { passwordRequired: true, challengeToken } and no session. challengeToken is a
    10-minute JWT with its own purpose claim, carrying the LoginCode id; jwtAuth rejects it as a
    session. The server reveals that a password is needed only AFTER the code proved the caller
    owns the email, never before.
- POST /auth/password/verify { challengeToken, password }
  - Correct password issues the session. Count failures on that LoginCode row; after 5 the
    challenge is dead and the user starts again. Same generic 401 for every failure.
- POST /auth/password/setup { setupToken, newPassword }
  - 15 to 128 characters, no composition rules, must not equal the email. bcrypt it, then issue
    the session.
- Tokens gain an `amr` claim: "pin", "email_code" or "password+email_code". jwtAuth treats a
  missing amr as "pin" so existing tokens keep working.
- The platformAdmin claim is now issued ONLY on the password+code path. Change PIN login so it
  never includes the claim, and update the Piece 2 tests to match. platformAuth must also require
  amr === "password+email_code".
- Local testing aid: only when NODE_ENV is not "production" AND AUTH_DEV_ECHO_CODES is "true",
  print the code to the console once. In every other case a code is never logged.
- Add expired and used login codes to the existing nightly cleanup job.

Frontend: the Login page, following docs/design/DESIGN_SYSTEM.md
- Two tabs: "Admin sign-in" (default) and "Staff PIN" (the existing PIN pad, unchanged).
- Admin sign-in is two steps on one card: email, then the 6-digit code (one input,
  inputmode="numeric", autocomplete="one-time-code", paste works). If the server answers
  passwordRequired, show a third step asking for the password (autocomplete="current-password").
  "Send a new code" is disabled for 30 seconds after each send. "Use a different email" goes back.
- First-time platform admin: a "Create your password" step with the 15-character rule shown as
  a hint before they type, not as an error after.
- Errors in plain words, never saying whether an email is registered. Visible labels, keyboard
  only works, works at 375px.

Tests
- Unit: code generation and hashing; expiry; attempt counting; rate limits; password rules.
- Integration: unknown email and known email give identical responses; correct code signs a club
  admin in; wrong code five times kills it; an old code stops working after a new one is requested;
  a used code cannot be reused; demo accounts get nothing; platform admin needs both factors; the
  setup token cannot be used as a session; PIN login never yields platformAdmin; a platform route
  refuses a PIN session even for a flagged account.
Run typecheck, unit and integration tests, and the frontend build and lint.
List every new env var (LOGIN_CODE_SECRET, AUTH_DEV_ECHO_CODES, the app base URL) and where it
must be set for the sandbox service.
```

## Prompt 5a — Design system foundation: tokens, fonts, app shell

```
Read CLAUDE.md and docs/design/DESIGN_SYSTEM.md first, then open the three mockups in
docs/design/reference/. Frontend, plus one small backend addition in item 7. Do not redesign
page content yet: this piece changes the foundation and the frame around the pages.

1. Tokens: map every color in DESIGN_SYSTEM.md section 1 onto the existing CSS variables in
   frontend/src/index.css (light theme) and add the ones that have no variable yet (ink-2,
   hairline, accent-soft, accent-row, accent-chart, and fg/bg pairs for success, warning, danger,
   neutral). Expose them in tailwind.config.ts. Keep the .dark block compiling but do not restyle it.
   Set --radius to 8px and add a 12px card radius.
2. Fonts: add @fontsource/manrope (600) and @fontsource/inter (400, 500, 600), import them in
   main.tsx, set Inter as the body font and add a `font-display` Tailwind family for Manrope.
   Remove any runtime request to Google Fonts. Ask me before installing: show the two package names.
3. Components in frontend/src/components/ui: bring button (44px, primary and secondary), input,
   badge (success, warning, danger, neutral), card (1px border, no shadow), table and tabs in line
   with section 5. Change the shared component, not each page.
4. App shell: create components/AppShell.tsx with the sidebar from the mockups (club and season
   header, search field that is only a visual placeholder for now, grouped nav with counts, user
   and role at the bottom) and a main column. Nav groups and role visibility as in section 4;
   link only to routes that exist today and leave the others out. Below 900px the sidebar becomes
   a menu button plus the existing Sheet component.
5. Replace TopBar with AppShell in the protected layout in App.tsx. Keep every existing route,
   guard and redirect working, and keep the settings menu actions (logout and the rest) reachable
   from the user block in the sidebar.
6. The demo and guided tours (GuidedTour, DemoAdminTour, PublicDemoTour) point at elements by id
   or data attribute. Find every anchor that lived in TopBar and move it to the matching element
   in AppShell so no tour step breaks. List the anchors you moved.
7. Remove the hard-coded club. "Wedgewood Pool" and the Wedgewood logo are written into
   TopBar.tsx and PinSignIn.tsx; with several clubs that shows the wrong name. Add
   `club: { id, name, slug }` to every sign-in response (PIN, email code, password) and to the
   stored session, with tests. AppShell shows that club's name, and a tile with its initials in
   place of a logo. The PIN screen says "Welcome to Splash Manager" until Poolside mode gives it
   a club. Leave Landing.tsx alone: that mention is marketing copy.

Verify: backend typecheck and tests, then `cd frontend && npx tsc -b && npm run lint && npm run build`.
Lint currently fails on one older `any` in hooks/useManualCheckin.ts: fix that line properly as
part of this piece so lint is clean. Then tell me which existing
pages now look wrong inside the new shell, so we can fix them page by page. Do not fix them in this piece.
```

## Prompt 5 — Screen: Clubs page

```
Read CLAUDE.md and docs/design/DESIGN_SYSTEM.md first. Use docs/design/reference/members.html as
the pattern for this page: it is the same "list plus actions" layout. Frontend only.

1. frontend/src/lib/auth.ts and api.ts: store and expose `platformAdmin` from the login response;
   add typed API functions listClubs() and createClub().
2. frontend/src/App.tsx: add route /platform/clubs inside the protected layout, guarded by a
   `platformOnly` option on ProtectedRoute that redirects non-platform users to /dashboard.
3. AppShell: add a "Venderly" nav group with "Clubs", visible only to platform admins.
4. frontend/src/pages/PlatformClubs.tsx, built only from the shared ui components and tokens:
   - Page header: title "Clubs" with the total count, primary action "Create club".
   - Table in a card: Club (name, with slug beneath in muted text), Status badge, Staff, Members,
     Created. Counts in tabular numerals. Row hover and keyboard focus per the design system.
   - States: skeleton rows while loading; empty state "No clubs yet" with a "Create club" action;
     error state with Retry.
   - "Create club" dialog: visible labels on every field, validate on blur, slug suggested from
     the name but editable, hint text under slug and admin email, server 409 errors shown on the
     matching field, primary button "Create club" disabled only while the request is running.
   - On success close the dialog, refresh the list and show a toast: "Club created. Invite sent
     to <email>." If the API returns inviteSent false, show instead a warning toast with a
     "Resend invite" action. There is no PIN anywhere in this flow.
   - Clicking a club row opens a detail panel beside the list (sheet on small screens): its admins
     with a "Resend invite" action each, and an "Invite another admin" form.
   - Fully keyboard usable; works at 375px width (table scrolls inside its card, dialog becomes a sheet).
Run `cd frontend && npx tsc -b && npm run lint && npm run build`, then check the page against
DESIGN_SYSTEM.md section 6 and 7 and list anything that does not comply.
```

## Prompt 5b — Separate the Venderly workspace from the club dashboard

```
Read CLAUDE.md and docs/design/DESIGN_SYSTEM.md (section 4, "Two workspaces") first.
Frontend only. No backend or database change: the server side is already separate.

Problem: the Clubs page renders inside the club dashboard's frame. It shows a club's name at
the top and sits at the bottom of the club's menu, so two different products look like one.
They must look and feel like two separate places.

1. Create components/PlatformShell.tsx, a sibling of AppShell that shares its layout pieces
   (extract the shared sidebar frame into one component; do not copy and paste it).
   - Header: a "V" tile, "Venderly" as the title, "Splash Manager admin" beneath. Never a club name.
   - Navigation: one group with "Clubs" and its count. Nothing from the club menu.
   - User block: name, the label "Venderly admin", and the settings menu with Sign out and
     "Go to <home club name> dashboard".
   - Same responsive behaviour as AppShell (visible from 900px, sheet below).
2. Routing in App.tsx: move /platform/* out of the club layout into its own protected layout
   that uses PlatformShell and requires platformAdmin. Anyone else is redirected to /dashboard.
3. AppShell (club dashboard): remove the "Venderly" nav group entirely. For a platform admin
   only, add "Venderly admin" to the user settings menu so they can get back. A club admin must
   see no trace of the Venderly workspace anywhere.
4. Landing after sign-in and in RootRedirect: platform admins go to /platform/clubs, everyone
   else to /dashboard as today.
5. The role label "Platform admin" becomes "Venderly admin" everywhere it is shown.
6. Browser tab title: "Venderly admin" on /platform pages, the club's name on club pages.

Tests: the nav-building logic for both shells (club admin, staff, demo admin, platform admin);
a club admin cannot reach /platform/clubs; the post-sign-in destination for each kind of account.
Run frontend typecheck, lint, build and the unit tests. Then open both workspaces in a browser
at 1200px and 375px and confirm that no club name appears anywhere on a /platform page.
```

## Prompt 5c — Open a club's dashboard from Venderly, read-only (run after Prompt 6)

```
Read CLAUDE.md first. Backend and frontend. Do not start until I say so.

Goal: from the Clubs page a Venderly admin can open any club's dashboard to look, and cannot
change anything there.

Backend
- POST /api/v1/platform/clubs/:id/view-session, behind jwtAuth then platformAuth. Issues a
  30-minute staff token for that club with role ADMIN plus two claims: viewOnly: true and
  actingStaffId (the Venderly admin's id). It never carries platformAdmin. Not available for
  demo clubs or inactive clubs. Writes a PlatformAuditLog row, action "club.view_start".
- One global rule, applied in jwtAuth or directly after it: a token with viewOnly may only make
  GET requests. Anything else returns 403 VIEW_ONLY_SESSION. Check that no existing GET route
  changes data; list any that do and fix them to POST first.
- Tests: the token cannot write on any route; it cannot reach /platform; it expires; a club
  admin cannot call the endpoint; the audit row is written; data returned is only that club's.

Frontend
- "Open dashboard" on each club row and in the detail panel. It opens the club dashboard in the
  same tab, keeping the Venderly session to return to.
- While viewing: a banner fixed above the club shell, "Viewing <club> as Venderly admin. Read
  only." with "Back to Venderly". Every create, edit and delete control is hidden or disabled
  with a tooltip saying why.
- When the 30 minutes end, return to the Clubs page with a plain message.
```

## Prompt 6 — Review before deploy

```
Read CLAUDE.md first. Do not change code unless I approve.

Review everything on v3 since commit 48f6884 as a senior reviewer:
1. Security: can any non-platform user reach cross-club data? Any path where the PIN or a token
   is logged or returned twice? Any query on club data missing a clubId scope?
2. Correctness: transaction boundaries, P2002 handling, the PIN retry loop.
3. Tests: what is untested?
4. Deploy: is the migration safe to run with `prisma migrate deploy` on the sandbox database
   while the old code is still serving requests?
Give findings ranked by severity with file and line, then a short deploy checklist for the
swim-club-v3-sandbox service only.
```

---

## After Prompt 1 is deployed to the sandbox: make yourself the first platform admin

Run in TablePlus against the SANDBOX database `swimclub_sandbox` only:

```sql
UPDATE staff SET is_platform_admin = true WHERE email = 'YOUR_SANDBOX_ADMIN_EMAIL';
SELECT email, role, is_platform_admin FROM staff WHERE is_platform_admin = true;
```

Then log out and back in, because the flag only enters the token at login.

---

## Planned for the Check-in step (not part of Step 1)

Agreed design, to be turned into prompts when we build the poolside screens:
- **Device pairing.** A club admin generates a short pairing code in the dashboard and types it on
  the gate tablet once. The tablet is then tied to that club, and can be switched off remotely.
- **Poolside mode.** A paired tablet can check members in and sell guest passes with no code per
  person. Allergies and emergency contacts are one tap away.
- **Manager PIN** for exceptions only: refunds, letting in an unpaid member, going over capacity,
  leaving Poolside mode. PINs are unique within a club.
- **Staff PIN login on unpaired devices is removed** once Poolside mode ships.
- "Remember this device for 30 days" for admins, automatic end-of-season expiry of staff access
  and paired devices, and check-in that tolerates a few minutes offline.

## Prompt 7 — The Venderly team: invite and remove Venderly admins

Today the first Venderly admin is created from settings at server start, and there is no way to
add a second one. Ryan and others need their own sign-in to the Venderly workspace.

```
Read CLAUDE.md and docs/design/DESIGN_SYSTEM.md first, then src/lib/platformBootstrap.ts,
src/lib/adminInvite.ts, src/routes/platform.ts and the sign-in code for Venderly admins.

A Venderly admin can invite and remove other Venderly admins. This is the highest level of
access in the product, so every step is recorded and nothing happens silently.

Before writing code, tell me:
1. How a club admin invite works today from the email to the first sign-in, and what a Venderly
   admin's first sign-in requires (code, password rules).
2. What happens today when an email is already on a staff row, in any club, active or not, and
   whether a staff row is ever deleted.
Wait for my reply before building.

Rules:
- A Venderly admin is a staff row in the internal club with isPlatformAdmin true, as today.
  Never set that flag on a row of a customer club, and never promote an existing account: an
  email that is already on any staff row is refused with a message that says where it is used
  ("already an admin of <club name>") so the person inviting knows what to change.
- An invited Venderly admin signs in the same way the first one does: emailed code, then a
  password under the existing rules, set at first sign-in. The invite link or code expires as
  club admin invites do, and can be sent again.
- Removing a Venderly admin takes effect at once: the account is switched off, cannot sign in,
  and any session it holds stops working on its next request. Tell me how sessions are ended
  today and whether that is already true.
- Nobody can remove themselves, and the last active Venderly admin cannot be removed.
- At most 10 invites an hour across the workspace, using the existing limits.

API, Venderly admins only:
- GET /api/v1/platform/team  lists Venderly admins: name, email, active or invited, when they
  were added and by whom, last sign-in if it is known.
- POST /api/v1/platform/team/invites  { name, email }
- POST /api/v1/platform/team/:staffId/resend-invite
- POST /api/v1/platform/team/:staffId/remove
Audit rows for each: "platform.admin.invited", "platform.admin.invite_resent",
"platform.admin.removed", with the actor and the target's id and email. Write a new row each
time; never edit one.

Frontend: a "Team" item in the Venderly workspace menu under Clubs. A table of the team, an
"Invite a Venderly admin" form with a line that says plainly what this access allows ("Can
create clubs, connect them to GoHighLevel and read registrations for every club"), resend for
people who have not signed in yet, and "Remove" with a confirmation that names the person.

Tests: only Venderly admins can use any of it; an email already on a staff row is refused and
nothing changes; a club's staff row never gets the flag; self-removal and last-admin removal
refused; a removed admin's next request is refused; the invite limit; audit rows written and
never updated. Run lint, typecheck, unit and integration tests. Do not commit, push or deploy.
```

## Prompt 8 — A switched-off staff member loses access at once

Found while building Prompt 7: a session lasts 8 hours and club routes do not look at the
database, so a lifeguard or club admin who was switched off keeps working until the token ends.
Venderly admins and demo sessions are already checked on every request.

```
Read CLAUDE.md first, then src/middleware/jwtAuth.ts and its tests.

Every request from a staff session is refused once that staff member is switched off or their
club is closed.

- In jwtAuth, for every session that is not already checked there (Venderly admins, demos),
  look up the staff row by id on each request: it must exist, be active, belong to the club in
  the token, still hold the role in the token, and its club must be active. Otherwise answer
  the same 401 an expired token gets, so the screen sends the person to sign in.
- One indexed query per request, selecting only the fields needed. No cache: a cache would
  bring the gap back.
- Tell me which routes use jwtAuth, so I know what this adds a query to, and whether any
  background or webhook path builds a staff session by hand.
- The gate keeps working when one tablet is signed in for a whole day: nothing here shortens
  a healthy session.

Tests: a switched-off staff member's next request is refused; a role changed from admin to
staff is refused on admin routes at once; a closed club refuses its staff; an active staff
member is unaffected; existing tests that build tokens by hand are updated to use real rows.
Run lint, typecheck, unit and integration tests. Do not commit, push or deploy.
```
