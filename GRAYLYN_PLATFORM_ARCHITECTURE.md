# Splash Manager — Platform Build Architecture (Graylyn first)

**Status:** Proposed · **Date:** 2026-12-29
**Companion docs:** `V3_SYSTEM_DESIGN.md` + `V3_BUILD_PLAN.md` (the self-serve funnel — comes later)
**Scope:** The *manual-provisioning* platform — a Venderly admin area that provisions a full
management dashboard per club, with **Graylyn Crest** as the first club. Automation (the
self-serve demo funnel) is deferred to Track A.

---

## Principles (follow these always)
1. **One app, one branch, one lane.** All work on `v3` -> sandbox service -> `swimclub_sandbox` DB.
   `main` / Wedgewood is NEVER touched.
2. **Config over code.** Clubs configure their own pricing and settings; we build the engine once.
3. **Manual first, automate last.** Provision Graylyn by hand now; the funnel comes at the end.
4. **Multi-tenant by `club_id`** (+ RLS per V3 Phase 0). Venderly admin uses a deliberate cross-club context.

---

## 1. Roles & auth (three levels, one app)
- **VENDERLY_ADMIN** — platform staff (Amar, Ryan). Cross-club. Provisions clubs, grants access.
- **CLUB_ADMIN** — a club's manager. Scoped to their `club_id`. Settings, staff, full management.
- **CLUB_STAFF** — lifeguard / front desk. Check-in, POS only.

Auth: who signs in how (decided 2026-12-29, modelled on Square, Shopify POS and Toast, where a
device is tied to a location and staff then need at most a short code):

| Who | Sign-in |
|---|---|
| Venderly admin | Email + password (15+ characters) + one-time code by email |
| Club admin, pool manager | Email + one-time 6-digit code by email. No password. |
| Gate tablet | Paired once to a club with a short code an admin generates; then "Poolside mode" |
| Check-in, guest pass sale | No code on a paired tablet |
| Refund, unpaid entry, over capacity, leaving Poolside mode | Manager PIN, unique within the club |
| Parents (member site) | Email + one-time code; QR pass at the gate |

A PIN is never enough to reach admin or platform screens. The platform-admin flag is
`Staff.isPlatformAdmin` (default false), NOT a new role: a Venderly admin stays a normal ADMIN in
their home club. The claim `platformAdmin: true` is issued only after password + code, and is
re-checked against the database on every platform request.

## 2. Data model (new / changed — Prisma, sandbox DB)
- **Club** — add: `logoUrl`, `primaryColor`, `timezone`, `status`, `stripeConnectAccountId`.
- **ClubSettings** (1:1 Club) — the config a CLUB_ADMIN edits:
  - membership: `adultPrice`, `childPrice`, `ageCutoff` (default 20), `maxMembers` (default 8)
  - add-ons: `babysitterPrice`, `babysitterLimitPerFamily` (default 1)
  - guest pass: `guestAdultPrice`, `guestChildPrice`
  - party: `partyDepositPct` (default 50), `overCapacityGuestPrice`
  - payments: `installmentsEnabled`, `installmentFinalDueDate` (Memorial Day)
- **Person** — ensure `age`; capture one **emergency contact** per Membership.
- **AddOnPurchase** — household add-ons (babysitter): `membershipId`, `type`, `amount`,
  `adminOverride`. Unique `(membershipId, type)` unless `adminOverride`.
- **Installment** — `membershipId`, `amount`, `dueDate`, `status`, `stripePaymentIntentId`, reminder flags.
- **PartyBooking** — `clubId`, `date`, `headcountCap`, `depositAmount`, `depositPaidAt`,
  `balanceAmount`, `balanceDueDate`, `stripeCustomerId`, `stripePaymentMethodId`, `status`;
  over-capacity charges as child rows tagged with the booking id.
- Existing (reuse): Membership, Person, CheckinEvent, GuestPassPurchase, WebhookEvent, MemberEditLog, Prospect, IngestionJob.

## 3. API surface
- **Platform (VENDERLY_ADMIN):**
  - `GET  /api/v1/platform/clubs` — list all clubs
  - `POST /api/v1/platform/clubs` — provision a club (name, admin email) -> seeds club + admin
  - `POST /api/v1/platform/clubs/:id/grant` — grant / invite an admin
- **Club admin (CLUB_ADMIN):**
  - `GET|PUT /api/v1/admin/settings` — pricing / add-on config
  - staff CRUD + reports (exist)
- **Registration & payments:**
  - `POST /api/v1/register` — intake -> auto-price from ClubSettings -> Stripe -> persist
    (interim: keep Ryan's GHL form -> webhook)
  - `POST /api/v1/webhooks/stripe` — payment events
  - cron: installment reminders; party balance charged the day before
- **Parties:** CRUD + `POST /api/v1/parties/:id/charge-balance`
- Existing: auth, dashboard, checkin, members, guestPass.

## 4. Frontend screens (React / Vite)
- **Venderly Admin (new):** ClubsList, CreateClub, ClubDetail (grant access).
- **Club dashboard (existing + new):**
  - **Settings** (new): pricing & add-ons editor — the config.
  - **Login** (change): `/login` is admin email sign-in; `/login/:clubSlug` adds that club's 6-digit staff PIN keypad.
  - **Parties**, **Lifeguard view**, **Finance filters** (new — Wave 2).
  - Existing: Dashboard, Members, Reports, AdminStaff, AdminActivity.

## 5. Tenancy & deploy
- One service: `swim-club-v3-sandbox` (branch `v3`) -> `swimclub_sandbox` DB. Promote to
  `main` -> `swim-club-v2-dev` only after test. Wedgewood stays safe.
- RLS: `club_id` context middleware + policies (V3 Phase 0). Venderly admin = deliberate cross-club context.
- Stripe: member payments via the club's **Connect** account; charge metadata tags sub-account + category for finance roll-up.

## 6. Build order
1. **Auth**: `isPlatformAdmin` flag + platform guard (email/password login follows later). *(small)*
2. **Venderly Admin**: clubs list + create / provision club. *(the control panel)*
3. **Provision Graylyn** (seed club + admin login).
4. **Club Settings**: pricing / add-ons config.
5. **Registration + auto-pricing + Stripe + installments** -> Wave 1 done -> **open 2027 registration**.
6. **Babysitter, parties, lifeguard POS, concessions, finance filters** -> Wave 2 (before pool opens).
7. **Harden -> promote to live.**
_Later:_ self-serve funnel (Track A — `V3_BUILD_PLAN.md`).

## 7. Skills in use
- `prisma/skills@prisma-database-setup` / `prisma-client-api` — schema + client (official)
- `stripe/ai@stripe-best-practices` — deposits, saved cards, Connect, installments (official)
- `supabase/agent-skills@supabase-postgres-best-practices` — Postgres RLS for tenancy
- built-in `engineering:system-design`, `frontend-design` for structure + UI
