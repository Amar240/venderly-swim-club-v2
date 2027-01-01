# Step 10 — Connect the member site (My Graylyn): Claude Code prompts

Priority changed on 2027-01-01: Graylyn is opening 2027 registration, and families must be able
to register, pay and reach their own My Graylyn page. The office and gate screens wait.

## What a family does

1. Opens Graylyn's Memberships page and fills in the GoHighLevel form. GoHighLevel takes the
   payment. (Working since Step 4.)
2. Our app receives the registration, creates the household and confirms the payment. (Working.)
3. The family gets an email with a private link to My Graylyn. (New: 10.3.)
4. My Graylyn shows their household, payment and, once active, their passes. (New: 10.1, 10.2.)

## The member site

Source: the repository `my-graylyn-preview` (a copy is on this computer at
`~/Desktop/my-graylyn-preview`). It is a small React site served at `/my-graylyn`, with public
club pages and a private account area. It has no real backend: a demo script answers with a
sample family. The account area reads the household's token from the address (`/my-graylyn#<token>`)
and sends it as `Authorization: Bearer <token>`.

What it calls, and what each becomes:

| Preview call | Becomes | Piece |
|---|---|---|
| `GET /api/graylyn-registration-demo/member` | `GET /api/v1/member` | 10.1 |
| `PATCH .../member/household/members/:id` | `PATCH /api/v1/member/household/members/:id` | 10.1 |
| `PATCH .../member/household/address` | `PATCH /api/v1/member/household/address` | 10.1 |
| `POST .../member/recover` | `POST /api/v1/member/recover` | 10.3 |
| `POST .../member/guest-pass` | answered "not open yet"; selling is Step 7.2b | 10.1 |
| `POST .../highlevel/return` | removed; the email link replaces it | 10.2 |
| `GET .../club-reviews` | removed (placeholder) | 10.2 |

Rules that do not change: the member site never talks to GoHighLevel or Stripe; every charge goes
through GoHighLevel; Wedgewood's live service and its database are not touched.

Run in order, one prompt per Claude Code turn. After each: read the diff, run the tests, commit
by hand.

## Before a real family registers

Code alone does not make this live. Each line needs a yes before the form is announced.

| # | What | Who | State on 2027-01-01 |
|---|---|---|---|
| 1 | The club confirms the 2027 prices on the form ($612 first member, $30 each additional, $100 bond, $100 babysitter). The PRD says $250 and $150. | Ryan, with the club | Not confirmed |
| 2 | Payment plans. The form takes only the first payment of a plan; nothing collects the later ones. Either switch plans off for launch (`plansOn: false`) or agree how the later payments are collected. | Ryan, with the club | Not decided |
| 3 | A production service and database, separate from the sandbox. Real families never go into the sandbox. | Amar, with Claude | Not built |
| 4 | Production settings: its own `JWT_SECRET`, `LOGIN_CODE_SECRET`, `INTEGRATION_ENCRYPTION_KEY`, `GHL_PAYMENT_MODE=live`, `MEMBER_SITE_URL`. | Amar | Not set |
| 5 | Graylyn created in production with its GoHighLevel location, a new webhook secret, and a GoHighLevel token that can read payments and forms and send messages. | Amar | Not done |
| 6 | The form's payment switched from test to live in GoHighLevel. | Ryan or Amar | Test |
| 7 | The workflow's webhook pointed at production, with production's secret. | Amar | Points at the sandbox |
| 8 | Test contacts and test orders removed from Graylyn's GoHighLevel account. | Amar | Still there |
| 9 | One real registration with a real card by one of us, start to finish: form, payment, household, email, My Graylyn, passes. Then refunded in GoHighLevel. | Amar and Ryan | Not done |

The form and its payment do not depend on pieces 10.1 to 10.3. Once lines 1 to 8 are done,
families can register and pay, and production keeps every household. The welcome email can be
sent afterwards to every household that registered before it existed (10.3 covers this).

---

## Prompt 10.1 — A private link per household, and the member API

Built 2027-01-01 (738 unit and 646 integration tests reported passing; diff reviewed).

```
Read CLAUDE.md and the top of docs/build/STEP10_MEMBER_SITE_PROMPTS.md first, then
src/services/personPasses.ts, src/lib/passCodes.ts, src/services/guestPasses.ts and
src/services/paymentConfirmation.ts. Then read, in ~/Desktop/my-graylyn-preview,
scripts/runGraylynPreview.cjs and the Household type at the top of
frontend/src/pages/MyGraylyn.tsx: the answer of GET /api/v1/member must fit what that screen
reads. Do not change anything in that folder.

Step 10, piece 1. Every household gets one private link. With it, a family can read and edit
its own household through a small member API. Real families' data goes through this, so treat
it as the most exposed surface in the product.

The link.
- One additive migration: model HouseholdLink, table household_links: id, clubId, membershipId
  (unique), tokenHash (unique), ciphertext, iv, authTag, keyVersion, createdAt, replacedAt
  DateTime?. onDelete Cascade from Club and Membership.
- The token is "SMH1." followed by 32 random bytes in base64url. Look-ups use its SHA-256 hash.
  The token is kept sealed with src/lib/secretBox.ts (owner: the club and "household-link"), so
  the same link can be sent again. It is never logged and never stored in an audit or edit row.
- The address is MEMBER_SITE_URL + "/my-graylyn#" + token. MEMBER_SITE_URL is a new environment
  variable (add it to .env.example); when it is missing, DASHBOARD_URL is used.
- A link is created when a "ghl_registration" household is created, and on first need for the
  ones that exist already. Replacing it makes the old link stop working at once.

Who may call the member API. A middleware reads "Authorization: Bearer <token>", finds the
household by the token's hash, and requires the club to be active. Anything else gets one and
the same 401. Count failures per address with the existing limits (a new scope, 30 per 15
minutes). Every answer carries Cache-Control: no-store. Mount under /api/v1/member in pilot and
full modes. These routes take no staff session and give none.

GET /api/v1/member answers with exactly these fields:
- householdEmail: the payer's email.
- address: { street, city, state, postalCode, country }, or left out when there is no street.
- roster: the household's active people, payer first:
  { id, firstName, lastName, isPrimary, age (number or null), phone (or null), email (or null) }.
- members: the same people as { firstName, lastName, age }.
- payment: { checkoutId, amountCents, totalCents, installments }.
  checkoutId is a short reference a family can read out to the office: "GC" + the last two
  digits of the season + "-" + 8 characters taken from the membership id, upper case. Put it in
  one function. amountCents is what has been confirmed as paid (the membership's payments).
  totalCents is the form's total. installments is [] in this piece.
- paymentMode: "live" when GHL_PAYMENT_MODE is not "test", otherwise "highlevel_test".
- schedule: the saved payment schedule as { date, amountCents }, or [].
- registrationReceipt: { subject, body } in plain words from what is saved: the season, the
  membership type, how many adults and children, the total, and what has been paid with its
  date. No card details: none are stored.
- memberPasses: for an ACTIVE household, each active person's pass as { id, name, code }, made
  through the existing pass service. For any other household, [].
- guestPasses: []. guestPrices: { adult, child } in cents from the club's Pricing settings, or
  1000 and 500 when there are none. guestPurchaseEnabled: false.
Nothing else is returned: no internal ids beyond the people's ids, no GoHighLevel ids, no
review reasons, no staff names.

PATCH /api/v1/member/household/members/:id  { firstName, lastName, phone? }
Names 1 to 80 characters. Phone: a 10-digit US number in the forms the preview accepts, stored
the way the app stores phones today, or left out to clear it. Only a person of the caller's own
household; any other id is 404. Answers 204.
PATCH /api/v1/member/household/address  { street, city, state, postalCode, country }
Lengths as in the preview's demo script. Answers 204.
Both write a row a club admin can see in Activity, marked as changed by the family. Tell me
first how MemberEditLog names who made a change, since it requires a staff member today, and propose the smallest additive change that lets it say "the family".

POST /api/v1/member/guest-pass answers 409 { code: "GUEST_PASSES_NOT_OPEN" }.

For the office: in the member details of a "ghl_registration" household, ADMIN only:
"Member site link" with "Copy link" and "Replace link" (asks first). The server route for it
never returns the link to staff who are not admins, and writes an edit-log row on replace.

Tests. Unit: token and hash helpers; the checkoutId; the receipt text. Integration: the answer
for the sample registration household, before and after its payment is confirmed (passes appear
only when active); unknown, replaced and other-club tokens all get the same 401; failures are
limited; a family cannot read or edit another household's person; edits are logged as the
family's; guest-pass answers 409; the answer never contains a GoHighLevel id, a review reason
or a token; an admin can copy and replace the link and staff cannot; 503 when the encryption
key is not usable.
Run lint, typecheck, unit and integration tests. Do not commit, push or deploy.
```

## Prompt 10.2 — Bring the member site into this repository and serve it (after 10.1)

Built 2027-01-01 from my-graylyn-preview at commit 347c778 (782 unit and 646 integration tests
reported passing; diff reviewed). Later changes to the preview must be brought into
member-site/ by hand, or made there directly.

```
Read CLAUDE.md and the top of docs/build/STEP10_MEMBER_SITE_PROMPTS.md first, then src/app.ts
and the build scripts in package.json, and V3_PILOT_DEPLOYMENT.md for the build command the
hosting service runs.

Step 10, piece 2. The member site becomes part of this repository and is served by this app at
/my-graylyn, talking to the member API from piece 1.

The hosting service's build command is stored in the service, not in this repository (read from
AWS on 2027-01-01):
  npm ci && cd frontend && npm ci && cd .. && npm run db:generate && npm run build
It installs only the root and frontend/. Make the member site build without changing that
command: the root "build" script installs member-site's packages itself (npm ci inside
member-site) before building it. Say so in the report, so the command can stay as it is on
every service.

Before writing code, tell me:
1. Whether anything in that build command would still have to change, and why.
2. Which paths the current frontend's static files use, so the two builds cannot collide.
3. What the current Content-Security-Policy allows, and what the member site needs
   (its forecast reads https://api.weather.gov directly from the browser).
Wait for my reply before building.

Bringing it in.
- Copy ~/Desktop/my-graylyn-preview/frontend into this repository as member-site/, as its own
  package with its own build. Do not merge it into frontend/: the two have different styles.
  Leave out node_modules and dist. Do not copy scripts/runGraylynPreview.cjs. Keep the source
  repository untouched.
- Its built files are served under a path of their own that cannot collide with the
  dashboard's, and /my-graylyn and /my-graylyn/* return its index.html. The dashboard keeps
  every path it has today.
- The root build builds both. Tell me the one command to run locally.

Changes inside member-site/:
- All calls go to /api/v1/member (see the table in this file). One constant for the base path.
- Remove the local-preview switch, the "highlevel/return" flow and its component, the
  club-reviews request, and the "Manage installment payment" link, which points at a page that
  does not exist. Remove "simulation" wording that can no longer appear.
- paymentMode may be "live" or "highlevel_test". In test mode show one quiet line, "Test mode.
  No real money was charged." In live mode show nothing about modes.
- age can be null for adults everywhere it is typed.
- On the payments page, the first payment of a plan is shown as paid only when the answer's
  payment.amountCents is more than 0. Today the page marks it paid always. Later payments stay
  "Scheduled".
- Errors from the member API come in the app's usual shape, { status, error: { code, message } }.
  A 401 means the link does not work: show the recovery screen. A 429 or 503 shows its message.
- When guestPurchaseEnabled is false, the guest page says "Guest passes will be available
  before the pool opens."
- The "2027 membership" section links to the registration page. Its address comes from one
  constant, REGISTRATION_URL, in graylynClubContent.ts; set it to the placeholder
  "https://REPLACE-WITH-MEMBERSHIPS-PAGE" and tell me in your report that it must be replaced
  before go-live. Replace the "coming soon" sentence with "2027 registration is open."
- With no token, or a token the server refuses, the account pages show the existing recovery
  screen. Nothing private is shown or cached.

Serving it safely: no-store on index.html for /my-graylyn; long caching only for hashed asset
files; the Content-Security-Policy for these pages allows what the site needs and nothing
more; a Referrer-Policy of no-referrer on /my-graylyn pages, because the token sits in the
address. The token is in the fragment, which browsers do not send to servers; do not move it
into the path or the query.

Tests: the server returns the member site for /my-graylyn and a deep path, the dashboard for
its own paths, and the API is not shadowed; headers as above. Build both frontends. In a
browser against the local database: open a household's link from piece 1, see the household,
edit a name, see passes for an active household and none for an unpaid one, and open
/my-graylyn with no token.
Run lint, typecheck, unit and integration tests. Do not commit, push or deploy.
```

## Prompt 10.3 — The welcome email with the link (after 10.2)

```
Read CLAUDE.md and the top of docs/build/STEP10_MEMBER_SITE_PROMPTS.md first, then
src/lib/mailer.ts, src/lib/ghlClient.ts and src/services/paymentConfirmation.ts.

Step 10, piece 3. A family gets its My Graylyn link by email when its payment is confirmed, and
can ask for it again.

GoHighLevel already emails every payer a receipt with a PDF, from the club's own address
(seen 2026-12-30, sender mail@graylyncrestswimclub.com). This piece does not send receipts and
the welcome email does not repeat amounts: it carries the link and the reference only.

Before writing code, open HighLevel's documentation for "Send a new message"
(POST /conversations/messages) and tell me its required fields for an email to a contact, the
scope it needs, and what it returns. Wait for my reply before building.

Sending.
- A member email can go out two ways, chosen for the whole server by a new environment
  variable MEMBER_EMAIL_VIA: "ghl" sends through the club's own GoHighLevel account with the stored
  token (type "Email", the household's contact id, a subject and HTML); "ses" uses the existing
  mailer. Default "ghl".
- GoHighLevel client: add sendEmailToContact(contactId, subject, html). Same timeout, retry and
  logging rules; never log the subject's recipient, the HTML or the link.
- One table to remember what was sent, additive: member_emails: id, clubId, membershipId, kind
  ("welcome" or "link_requested"), via, status ("sent" or "failed"), error name, createdAt.
  No address and no link in it.

Welcome email. When a household's payment is confirmed and it becomes ACTIVE (automatically,
by settling a review, or by an admin accepting a payment), send one welcome email, once per
household: subject "Welcome to Graylyn Crest Swim Club: your My Graylyn link". Plain, short
HTML: a greeting by first name, what My Graylyn is for, one button with the link, the
registration reference, a line that the link is private to the household, and the club's
contact address. Use the club's name from the database, not a fixed string. Sending must never
undo or delay the confirmation: do it after the transaction, and a failure is recorded and
retried by the timed payment job (at most 3 tries).

Asking again. This route takes no link, so mount it before the link check that guards the
other member routes, with no-store like them. POST /api/v1/member/recover { email }: always
answers 204 after the same short delay, whatever the email. When the email is the payer's email of exactly one household in a
club, that household gets a "link_requested" email with its current link. At most 3 per
household per day and 10 per address per hour, using the existing limits.

Households that were already active before this piece existed get their welcome email too, but
not by surprise: nothing is sent to them until a Venderly admin presses "Send welcome emails"
in the club panel, which shows how many households are waiting first. After that, the timed job
keeps up by itself. In test payment mode the button says so.

For the office: the member details show "Welcome email: sent Jan 1" or "not sent yet" with a
"Send again" action for admins. When a send failed, say why in plain words. The likely one is
that the club's GoHighLevel token may not send messages: name the permission to add
("conversations/message.write") in the Venderly admin's club panel, not on the family's page.

One wording fix in member-site/src/pages/GraylynClubPages.tsx: the waitlist answer ends "You'll
still need to complete registration when it opens." Registration is open, so end it at
"complete registration."

Tests with a stand-in for GoHighLevel: one welcome per household however it becomes active; a
failed send is retried and never blocks activation; recover gives the same answer for known and
unknown emails and respects its limits; no email address or link in logs or in member_emails.
Run lint, typecheck, unit and integration tests. Do not commit, push or deploy.
```
