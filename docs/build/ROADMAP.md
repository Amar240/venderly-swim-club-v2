# Splash Manager — build roadmap

Last updated: 2026-12-30. This is the single list of what we are building, in order, and where
each step stands. Detailed prompts live in the `STEP*` files beside this one.

## Rules that never change

- All work is on branch `v3`. `main`, the live Wedgewood service (`swim-club-v2-dev`) and its
  `swimclub` database are never touched.
- Claude Code writes the code. Amar runs every git command by hand. Nothing is pushed or deployed
  without Amar doing it.
- Secrets go straight into App Runner environment variables. Never into the repo or a chat.
- Stripe and GoHighLevel are used in test mode until the go-live checklist says otherwise.
- Every charge to a member goes through GoHighLevel. Our app never charges Stripe directly.
  See `docs/integration/GHL_STRIPE_INTEGRATION.md` for why.

## Steps and status

| # | Step | Status | Depends on |
|---|------|--------|------------|
| 1 | Venderly admin workspace | Done, committed locally, not pushed | — |
| 2 | Security fixes | Done, deployed to the sandbox | 1 |
| 3 | Sandbox deploy | Done 2026-12-30 | 2 |
| 4 | Connect Graylyn: registration intake and pricing | Done 2026-12-31: form to household to confirmed payment to active member, in the sandbox | 3 |
| 5 | Restyle the club dashboard in A2 | Not started | 3 |
| 6 | Installments | Blocked on test A | 4 |
| 7 | Gate: paired tablet, Poolside mode, QR pass, guest passes | 7.1 written (`STEP7_GATE_PROMPTS.md`) | 4 |
| 8 | Parties | Blocked on test A or B | 6 |
| 9 | Finance dashboard, concessions and swim-meet reporting | Not started | 4 |
| 10 | Member site | Waiting on answers from Dhanush | 7 |
| 11 | Go-live for Graylyn | Not started | 4 to 9 |

Later, not scheduled: read-only "Open dashboard" for Venderly support (Prompt 5c in the Step 1
file), and the self-serve sign-up funnel (Track A).

## Step 1 — Venderly admin workspace (done)

Create clubs, invite club admins, sign in by emailed code, platform-admin password step, the A2
design system, and a Venderly workspace kept separate from the club dashboard.
Prompts: `STEP1_VENDERLY_ADMIN_PROMPTS.md`.

## Step 2 — Security fixes (done)

The Prompt 6 review said "do not deploy yet". The fixes, committed on 2026-12-30:

1. PIN sign-in is scoped to one club: `POST /auth/login` needs `clubSlug`; staff sign in at
   `/login/:clubSlug`; a PIN only has to be unique inside its club.
2. Failed-attempt limits live in the database (`sign_in_limits`), per address, per club and per
   account, so a restart or a second server cannot reset them.
3. An expired demo cannot be signed into, and demo cleanup runs per club.
4. Asking for a new email code no longer cancels the earlier one for someone else.
5. Bad JSON returns `400 INVALID_JSON` and nothing from the body is logged.
6. Setting the first platform password writes an audit row and re-checks the account.
7. The low-priority findings (deactivated home club, resend counting, three queries missing
   `clubId`).
8. PINs are exactly 6 digits; repeated or in-order PINs are refused; seed PINs are 6 digits.

Any 4-digit PIN in an existing database stops working, so staff in the sandbox need new PINs
after deploy.

## Step 3 — Sandbox deploy

Checklist: `STEP3_SANDBOX_DEPLOY.md`.

## Step 4 — Connect Graylyn

Goal: a family submits Graylyn's 2027 form in test mode and the household appears in the sandbox
with the right price check. Prompts: `STEP4_GRAYLYN_INTAKE_PROMPTS.md`.

- 4.1 Each club gets its own webhook secret. Done.
- 4.2 Pricing settings. Done, in an adult and child model that the real form does not use.
- Capture of a real test registration through the Memberships page. Done 2026-12-30; the
  scrubbed sample is `docs/integration/samples/registration-2027-pay-in-full.sample.json`.
- 4.2b Pricing settings follow the form: first member, each additional member, a bond by
  membership type, babysitter, part owner now.
- 4.3 Registration intake: read the delivery, rebuild the member list, recompute the price,
  save the household as inactive and awaiting payment, and flag anything that does not add up.
- 4.3b A Venderly admin can process a stored registration again.
- 4.4 "Needs review" list for club admins.
- 4.5 Confirm the payment and make the membership active. Needs a capture of GoHighLevel's
  Payment Received trigger first.

Open on 2026-12-30: the club has not confirmed the form's prices; the form's payment plans
charge only the first payment (later payments are Step 6); the form was still being edited.

## Step 5 — Restyle the club dashboard in A2

One prompt per page, in this order: Today, Members, Member detail, Staff, Reports, Activity and
Form submissions. In the same step: a "Sign in" link on the landing page, and remove the
Wedgewood name from report file names, the weekly email, and the member welcome pages.

## Step 6 — Installments

Our app works out the dates (last one by Memorial Day, 31 May 2027) and asks GoHighLevel to
create an invoice schedule with auto-pay. Blocked until test A in the integration plan shows
that auto-pay works on Graylyn's account.

## Step 7 — Gate

Tablet paired once to a club, Poolside mode, manager PIN for refunds and overrides, QR pass per
member, guest passes counted at the gate, check-in that survives a short network drop. Notes are
in "Planned for the Check-in step" at the end of the Step 1 file.

## Step 8 — Parties

50% at booking, balance the day before, shown on a calendar. Uses GoHighLevel's Rentals feature
if test B shows it is available; otherwise our app creates a two-part invoice (needs test A).

## Step 9 — Finance

One view of membership, parties, guest passes, concessions and swim-meet income, read from
GoHighLevel and checked nightly against Stripe payouts, fees, refunds and disputes.

## Step 10 — Member site

Private link per household, QR passes, guest passes, payment history. `my-graylyn-preview` has
useful screens; reuse depends on Dhanush's answers about the missing backend and code ownership.

## Step 11 — Go-live for Graylyn

Decide where Graylyn's production service and database run, switch Graylyn's forms from test to
live, load existing households if the club wants that, train the admins, and keep the sandbox for
testing.

Move to the Splash Manager domain, all at once, when everything else is ready (decided
2026-12-30):
1. Verify the domain in SES (DNS records at the registrar) so email can come from `support@`.
2. Request SES production access. Approval takes about a day, so ask a few days ahead.
3. Set `SES_FROM_ADDRESS` to the support address and update the `SandboxSendSignInEmail`
   permission, which names the test sender `amarnath@udel.edu`.
4. Point an `app.` address on the domain at the service and set `DASHBOARD_URL` and
   `CORS_ORIGIN` to it.
Until then the sandbox sends only to SES-verified addresses, from `amarnath@udel.edu`.

## Graylyn's requirements, mapped to steps

| Need | Who does it | Step |
|------|-------------|------|
| 2027 registration, $250 adult / $150 child, up to 8 people | Form charges, our app re-checks | 4 |
| Babysitter $100, one per family, admin override | Our app's rule, added to the form | 4 |
| Installments finished by Memorial Day | Our app sets dates, GoHighLevel charges | 6 |
| Parties: 50% now, balance the day before, calendar | GoHighLevel invoice, our app tracks | 8 |
| Gate QR check-in, one shared lifeguard login | Our app | 7 |
| Guest passes $5 child / $10 adult | Form sells, our app counts at the gate | 7 |
| Concessions and swim-meet reporting | GoHighLevel sells, our app reports | 9 |
| Finance dashboard | Our app reads GoHighLevel and Stripe | 9 |
| Email or PIN sign-in | Our app | 1, 2 |
| Swim team | Stays on Swimmingly, out of scope | — |

## Open questions

For Ryan:
1. Who created the draft workflow "New Memberships Info to AWSV2" in Graylyn's sub-account? It
   points at the live Wedgewood service and must stay unpublished.
2. Is the Rentals feature on Venderly's GoHighLevel plan, and can it be turned on for Graylyn?
3. When does Graylyn want 2027 registration to open?
4. Can the 2027 form get two changes: a hidden field holding the members as structured data, and
   a babysitter option?

For Dhanush: where the backend and registration page of `my-graylyn-preview` live, and whether
Venderly may reuse the code.

For Graylyn's board:
1. Are emailed sign-in codes acceptable for admins?
2. Does a babysitter count as one of the 8 people on a membership? The pricing rule treats a
   babysitter as an extra, outside the 8.

Known limit of the sandbox: it runs in pilot mode, where the gate webhooks (check-in, sign-out,
guest pass) and webhook replay are off. Staff management and Form submissions work for real club
admins since 2026-12-30. Before Graylyn's gate goes live, their club needs a service running in
full mode (Step 11).

Found while building 4.3 (2026-12-30), to settle before real registrations open:

- Renewals. A person keeps the payer's GoHighLevel contact id, unique per club, so the same
  family's second season cannot be saved as a new person. Until a season-rollover design exists,
  such a registration is kept and marked FAILED with `contact_already_in_club`.
- Stored registrations. PROCESSED and RECEIVED events are deleted after 90 days; FAILED ones
  are kept forever with the family's details. Decide a limit for FAILED ones, and stop deleting
  RECEIVED ones unprocessed.
- Counts. "New members today", the weekly email and Venderly's membership count include
  households that have not paid yet.
- Filters. The Members page filters by tier (Family, Adult, Student); Graylyn's tiers are its
  membership type names, so its households match none of them.
- Timed jobs. The older jobs (sign-out, clean-up, weekly email) have no lock, and App Runner
  runs two instances during a deploy, so the Monday email could go out twice. Give them the
  Postgres lock the payment check uses.
- HighLevel API version. The client sends 2021-07-28. HighLevel released v4 on 2026-12-23 and no
  longer maintains the old one. Try v4 and switch the one constant in `src/lib/ghlClient.ts`.
- Audit rows. A failed invite resend renames its audit row (`src/handlers/platform.ts`, the
  resend-invite handler) so it does not count towards the hourly limit. Audit rows should never
  be changed; write a second row and count from that instead.

## Noted during Step 10 (2027-01-01)

- A family can rename a person from My Graylyn, and the pass then shows the new name. Every
  such edit is in Activity as "The family". Ask the club whether name changes should need the
  office's approval.
- An admin copying a household's link is not logged; replacing one is.
- On a phone, the member details panel in the club dashboard is cut off on the right (older).
- After 30 links that do not work from one address, that address waits up to 15 minutes, good
  links included.
