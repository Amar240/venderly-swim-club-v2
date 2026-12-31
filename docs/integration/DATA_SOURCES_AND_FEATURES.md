# Using everything GoHighLevel and Stripe know

Researched 2026-12-31. Nothing here has been called against Graylyn's account yet: the endpoint
names, scopes and fields come from HighLevel's and Stripe's public documentation (links at the
end). Each piece below starts with one real test call before any code is built on it.

## Where we are

The sign-up form pushes one delivery to our app through a workflow. That delivery has the family
and the form's total, and nothing else: no payment proof, no submission id, no history. Today our
app knows only what that one push contains.

## The idea: three sources instead of one

| Source | How we get it | What it is good for |
|---|---|---|
| Workflow webhook (have it) | GoHighLevel pushes on Form Submitted | Speed. The household appears seconds after sign-up |
| GoHighLevel API (new) | Our app asks, with the club's Private Integration token | Completeness. Payments, every submission, invoices, calendars, and writing back to the contact |
| Stripe API (new, read-only) | Our app asks, with a restricted read-only key | The money truth. Fees, refunds, disputes, and what reached the bank |

The push tells us something happened. The pull lets us check it, fill in what the push lacks, and
catch anything the push missed.

## What the GoHighLevel API gives us

All calls: base `https://services.leadconnectorhq.com`, header `Version: 2021-07-28`, the
sub-account's Private Integration token as the bearer. Limits: 100 requests per 10 seconds and
200,000 per day.

| Need | Endpoint | Scope | What it solves |
|---|---|---|---|
| Proof of payment | `GET /payments/transactions` (filter by `contactId`, dates, `entitySourceType`) | `payments/transactions.readonly` | Amount, status, live or test mode, source form, charge id. Replaces the planned second workflow for piece 4.5 |
| Order detail | `GET /payments/orders`, `GET /payments/orders/:orderId` | `payments/orders.readonly` | What was bought, for the receipt and the finance page |
| Every form submission | `GET /forms/submissions` (filter by `formId`, dates, search) | `forms.readonly` | A real id and time per submission, and a way to re-import anything a webhook missed |
| The contact | `GET /contacts/:id` | `contacts.readonly` | Current phone, email, custom fields, tags |
| Write back to the contact | `PUT /contacts/:id`, tags | `contacts.write` | Membership status, season and pass link on the contact, so GoHighLevel emails can use them |
| Installments | `POST /invoices/schedule`, `POST /invoices/schedule/:id/auto-payment` | `invoices/schedule.write` | Later payments charged by GoHighLevel on set dates (test A still has to prove this) |
| Invoices | `GET /invoices/` | `invoices.readonly` | Party balances, overdue list |
| Parties | calendars and appointments | `calendars.readonly`, `calendars/events.readonly` | The party calendar in our dashboard |
| Products | `GET /products/` | `products.readonly` | Concessions and swim-meet items for reports |

What a Private Integration cannot do: receive HighLevel's own webhook events (ContactCreate,
InvoicePaid, OrderCreate and so on). Those need a Marketplace OAuth app. So pushes stay on
workflow webhooks, and everything else is a pull. If Splash Manager grows to many clubs, a
Marketplace app is the upgrade path: one install per club, signed webhooks, no workflow to build
by hand.

The Payment Received workflow trigger, if we ever want a payment push: filter Source = Form and
Payment Status = Success. Without filters it fires for failed payments too, and for every payment
in the account.

## What Stripe gives us

A restricted key (`rk_...`) with Read on charges, refunds, disputes, payouts and balance
transactions, and None on everything else. It cannot charge, refund or move money.

| Need | What we read |
|---|---|
| What the club actually received | Balance transactions: gross, Stripe fee, net |
| When it reached the bank | Payouts and the charges inside each |
| Refunds and disputes | Refunds, disputes, with the member they belong to |
| Cross-check | Every GoHighLevel transaction has a matching Stripe charge |

The rule stays: our app never charges through Stripe. Stripe is read-only.

## What this adds, by PRD requirement

| Requirement | What the extra data makes possible |
|---|---|
| Registration | Payment confirmed automatically from the transaction; household turns active; a nightly check that every submission has a household and every household has a payment; "Import from GoHighLevel" for anything missed |
| Babysitter, admin override | Admin adds or removes a babysitter; the change is written back to the contact |
| Installments by Memorial Day | Invoice schedule with auto-pay created from the plan the family chose; our app shows paid, due, overdue; a membership is suspended at the gate when a payment is overdue |
| Gate, QR check-in | Pass link written to the contact so GoHighLevel emails each family its QR pass; unpaid or overdue households are stopped at the gate with a clear reason |
| Guest passes | Purchases read from transactions; passes counted down at the gate |
| Parties | Calendar and invoice read together: deposit paid, balance due the day before, overdue list |
| Concessions and swim meets | Sales by product and by day from orders |
| Finance dashboard | Gross, fees, refunds, net, payouts, by category and by week; export for the treasurer |

## Extra features that help a club run

From what other swim-club systems offer, and what this data makes cheap to build:

1. Live occupancy and a capacity limit at the gate.
2. Photo on file, shown at check-in, to stop pass sharing.
3. Guest waiver captured when a guest pass is used.
4. Waitlist with a membership cap, and automatic offers when a spot opens.
5. Pool closure broadcast (weather, maintenance) by email and text through GoHighLevel.
6. Renewal season: last year's families get a prefilled link; the board sees who has not renewed.
7. A family self-service page: who is on the membership, payments, guest passes left, the QR pass.
8. Treasurer's month-end pack: payouts matched to registrations, one click.
9. Board dashboard: members against the cap, money in against budget, busiest days and hours.

## Enterprise requirements for this work

- The club's GoHighLevel token and Stripe key are entered once by a Venderly admin, stored
  encrypted, never shown again, never logged, and never in the repo or a chat.
- Least privilege: read scopes first. A write scope is added only with the piece that needs it.
- One client for all GoHighLevel calls: timeouts, retries with backoff, and it stays under the
  rate limit.
- Every sync can run twice without changing the result.
- Every pull and every write-back is recorded: who or what triggered it, when, how many records.
- Data minimisation: store what the dashboard shows. Do not copy whole contacts or card details.
- The sandbox reads test-mode data only. Graylyn's account holds real families and real payments,
  so every sandbox call filters on the test form and `liveMode = false`.

## Order of work

1. Club connection: store the token, a "Test connection" button that lists what the token can read.
2. Payment confirmation from transactions. Finishes registration (replaces piece 4.5).
3. Nightly reconciliation and "Import from GoHighLevel".
4. Write-back to the contact: status, season, pass link.
5. Gate and guest passes.
6. Installments (after test A).
7. Finance dashboard with Stripe.
8. Parties, then the extra features.

## Needed from Venderly

- A Private Integration in Graylyn's sub-account (Settings, Private Integrations) with the read
  scopes in the table. The token goes straight into the app, not into chat.
- Later, a Stripe restricted read-only key for Graylyn's account.
- Ryan's yes to both, since they touch a customer's live account.

## Sources

- HighLevel API documentation and limits: https://help.gohighlevel.com/support/solutions/articles/48001060529
- Private Integrations: https://help.gohighlevel.com/support/solutions/articles/155000003054-private-integrations
- Scopes: https://marketplace.gohighlevel.com/docs/oauth/Scopes/index.html
- List transactions: https://marketplace.gohighlevel.com/docs/2021-07-28/ghl/payments/list-transactions
- Form submissions: https://marketplace.gohighlevel.com/docs/ghl/forms/get-forms-submissions.md
- Invoice schedules and auto-payment: https://marketplace.gohighlevel.com/docs/ghl/invoices/auto-payment-invoice-schedule
- Webhook guide (needs an OAuth app): https://marketplace.gohighlevel.com/docs/webhook/WebhookIntegrationGuide
- Payment Received trigger: https://help.gohighlevel.com/support/solutions/articles/155000003534
- Stripe restricted keys: https://docs.stripe.com/keys/restricted-api-keys
- Member Splash feature overview: https://membersplash.com/feature-overview/
