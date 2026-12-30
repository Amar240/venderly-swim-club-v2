# Step 1 — Venderly Admin: Claude Code prompts

Run these in order, one per Claude Code session turn. After each one: read the diff, run the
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

## Prompt 4 — API: list clubs, create club

```
Read CLAUDE.md first. Piece 4 of 5: API only, no frontend.

Create src/handlers/platform.ts and src/routes/platform.ts. Router uses jwtAuth then platformAuth.
Mount it at /api/v1/platform in src/routes/index.ts for BOTH the "pilot" mode and the default
(full) mode. Do not mount it in "demo" mode. Check how src/routes/apiV1.ts mounts routers and
match it.

GET /clubs
- Returns every club: id, name, slug, isActive, createdAt, staffCount, membershipCount.
- Exclude demo clubs (clubs linked to a Prospect) — read the schema to find the correct relation.
- Order by createdAt desc.

POST /clubs
- Body (zod): name (2–100 chars), slug (lowercase letters, digits, hyphens, 3–50 chars),
  adminName (2–100), adminEmail (valid email, lowercased), ghlLocationId (optional string),
  maxCapacity (optional int 1–5000).
- 409 CLUB_SLUG_TAKEN / STAFF_EMAIL_TAKEN / GHL_LOCATION_TAKEN on unique conflicts
  (handle Prisma P2002, do not pre-check-then-insert only).
- Generate a 4-digit PIN with crypto.randomInt. It must not match the PIN of ANY active staff in
  any club, because login scans all clubs by PIN: bcrypt.compare against every active staff hash,
  retry up to 20 times, then 503 PIN_SPACE_EXHAUSTED. Reuse helpers in src/lib/staffPins.ts if
  they already do this.
- In ONE transaction: create the Club, create its first Staff (role ADMIN, isPlatformAdmin false),
  write a PlatformAuditLog row (action "club.create", targetType "club", targetId, metadata with
  slug and admin email only — never the PIN).
- Response 201: the club, the admin (id, name, email) and the plain PIN exactly once. Never log it.

Tests:
- Unit tests for the body schema and PIN-collision retry.
- Integration tests in tests/integration/platform.test.ts following adminStaff.test.ts:
  non-platform admin gets 403 on both routes; list excludes demo clubs; create makes club +
  admin + audit row; duplicate slug returns 409 and creates nothing; the new admin can log in
  with the returned PIN and gets a token for the new clubId without the platformAdmin claim.
Run typecheck, `npm test`, and `npm run test:integration` if a test database is configured
(read TESTING.md); tell me clearly if integration tests could not run.
```

## Prompt 5 — Screen: Clubs page

```
Read CLAUDE.md first. Piece 5 of 5: frontend only, no backend changes.

1. frontend/src/lib/auth.ts and api.ts: store and expose `platformAdmin` from the login response;
   add typed API functions listClubs() and createClub().
2. frontend/src/App.tsx: add route /platform/clubs inside the protected layout, guarded by a
   `platformOnly` option on ProtectedRoute that redirects non-platform users to /dashboard.
3. Add a "Clubs" nav item visible only to platform admins. Find the existing nav in
   frontend/src/components and match its style.
4. frontend/src/pages/PlatformClubs.tsx, using the existing shadcn components, React Query setup
   (lib/queryClient.ts) and the look of AdminStaff.tsx:
   - Table: name, slug, status, staff, members, created. Loading skeleton, empty state with a
     "Create club" action, and an error state with retry.
   - "Create club" dialog: visible labels on every field, validate on blur, slug auto-suggested
     from the name but editable, server 409 errors shown on the matching field.
   - On success show the new admin's PIN once in a dialog with a copy button and the warning
     "This PIN will not be shown again", then refresh the list. Never store the PIN in state
     after the dialog closes, in localStorage, or in the URL.
   - Fully keyboard usable; works at 375px width.
Run `cd frontend && npx tsc -b && npm run lint && npm run build`.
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
