# GoHighLevel, Stripe and our app: who does what

Last updated: 2026-12-30. Based on GoHighLevel's help pages and developer documentation, and on
a read-only look at Graylyn's sub-account (`xEQAAncqyDgPvGDBuBWh`) and Stripe account.

## The one rule

Every charge to a member goes through GoHighLevel. Our app never charges Stripe directly.

Reason: GoHighLevel only records payments that were created through GoHighLevel. A charge made
straight in Stripe never shows up there, so receipts, reminders and automations would not fire
and the club would have two different records of who paid.
Source: https://help.gohighlevel.com/support/solutions/articles/155000005073

## Who owns what

| System | Its job | Owns | Never does |
|--------|---------|------|------------|
| GoHighLevel | Cash register and messenger | Forms, checkout, invoices, point of sale, store, receipts, reminders, email and text | Decide who may enter the pool |
| Stripe | The bank | Cards, the money, payouts, disputes | Talk to families |
| Our app (AWS) | The club's brain | Households and ages, pricing rules, check-in, QR passes, staff and roles, finance view | Charge a card |

Allergies, medical notes and children's details stay in our app. They are not copied back into
GoHighLevel beyond what the family typed into the form.

## How the three stay in step

1. GoHighLevel to our app: a workflow sends a webhook when a form is paid, an invoice is paid or
   part-paid, an order is made, or a booking changes. Our app updates the household and its
   balance.
2. Our app to GoHighLevel: API calls to create an installment plan, raise an extra charge, or
   update a contact after an admin edits a member. Sent from a queue and retried on failure.
3. Stripe to our app: read-only. Payouts, fees, refunds and disputes, for the finance view and a
   nightly comparison with GoHighLevel's totals.
4. Never: our app creating a charge, a customer or a subscription in Stripe.

Records are tied together by ids, not names:

| Our app | GoHighLevel | Stripe |
|---------|-------------|--------|
| `Club.ghlLocationId` | Sub-account (location) id | Connected account |
| `Person.ghlContactId` (primary member) | Contact id | Customer |
| `Membership.externalOrderId` | Order or transaction id | Payment intent |

Every incoming webhook is handled so that receiving it twice changes nothing the second time.

## What GoHighLevel can do

- Invoices with a payment schedule (installments), and auto-pay from a saved card with retries.
  API: `POST /invoices/schedule`, `POST /invoices/schedule/{scheduleId}/auto-payment`.
  https://marketplace.gohighlevel.com/docs/ghl/invoices/create-invoice-schedule
- A saved card on a contact that staff can charge later.
- Deposits on calendar bookings; the newer Rentals feature takes a deposit and can charge the
  balance on a set date.
- Workflow triggers for Payment Received (with product, status and source filters), Invoice,
  Order Submitted, Refund, Form Submitted.
- Webhook events to an app: InvoicePaid, InvoicePartiallyPaid, OrderCreate, OrderStatusUpdate,
  appointment and contact events.
  https://marketplace.gohighlevel.com/docs/webhook/WebhookIntegrationGuide
- Custom objects (10 per sub-account) and labelled links between contacts.

## Where it falls short

- No built-in price calculator in forms. Graylyn's form uses a custom script instead (below).
- No payment plan that must end by a fixed date. Our app has to work out the dates.
- A refunded installment stays marked as paid.
- Links between contacts cannot be read through the API, so family structure lives in our app.
- One Stripe account per sub-account.
- Nothing for the pool itself: gate check-in, QR checks, capacity, lifeguard screens.

## What Graylyn's account holds (checked 2026-12-30)

- Stripe is connected. Live and test mode are both enabled.
- 4,849 paid invoices totalling $26,376.75, about $5.44 each: concession sales through the point
  of sale. 182 drafts. 10 overdue for $1,830 in total, all party invoices made by hand.
- A store with 278 products, and paid event forms (dog swim, raffle, bingo and so on).
- No subscriptions.
- 24 forms. The ones that matter here: "Swim Club Memberships-2027 (LIVE)", its "TESTING ONLY"
  copy, and "Guest passes" ($10 adult, $5 child). The form named "Pool Parties" sells event
  tickets; there is no party booking form.
- The 2027 membership form and the guest pass form are both in Stripe test mode today.
- One calendar ("Social Events 2026"). Rentals is not among the calendar types shown.
- Three workflows: Banner Purchase, Succulent Event, and one draft (next section). Nothing sends
  payment or registration data to our app.
- As far as its payments show, 2026 membership dues did not go through this Stripe account (the
  club used Membership Toolkit).

## Do not publish this workflow

Graylyn's sub-account has a draft workflow, "New Memberships Info to AWSV2". Its webhook step
posts to the `/webhooks/ghl/` sign-up route of `g8ypkpkauk.us-east-2.awsapprunner.com`, which is
`swim-club-v2-dev`, the live Wedgewood service, and it carries Wedgewood's webhook secret. It has
never run. It must stay a draft. Graylyn's connection is a new workflow pointing at the sandbox
with Graylyn's own secret (Step 4).

## How the 2027 membership form sets the price (script read 2026-12-30, 10:50 PM)

The form families use is "Swim Club Memberships-2027 (LIVE)" (`5RxKuGMqCRGHU0AmU9pY`), embedded
on the Memberships page of Graylyn's website. A Custom HTML block in it holds a script. In the
visitor's browser the script:

1. Asks which membership this is (four types), then for the people: up to 2 adults including the
   person signing up (name, optional phone), up to 6 children (name and age, 0 to 20), and an
   optional babysitter (name). A trial-year member can tick "Become a part owner now".
2. Works out the total:
   first member + each additional member x (adults + children - 1) + the bond amount of the
   chosen type + the babysitter, if any + "part owner now", if ticked.
3. Offers payment plans, writes the amount due today into GoHighLevel's "Other amount" payment
   box, and locks the box.
4. Fills eight hidden fields: "Membership Type", "Membership Members", "Adult Count",
   "Child Count", "Calculated Total", "Payment Plan", "Due Today" and "Payment Schedule". If it
   cannot find one of them it refuses to charge and shows "Online sign-up isn't ready yet".

Numbers typed into the script. Not yet confirmed by the club as the real 2027 prices:

| Setting | Value |
|---|---|
| First member | $612 |
| Each additional member, adult or child | $30 |
| Bond: trial year, year 2, year 3 | $100 each |
| Bond: paid in full | $0 |
| Babysitter, one per family | $100 |
| Part owner now, trial year only | $100 |
| Adult listed as a child | $50, shown as text only, never added to the total |
| Most adults / most children / oldest child | 2 / 6 / 20 |

Payment plans in the script: pay in full; 2 payments one month apart; 4 monthly payments; monthly
until Memorial Day; every 2 weeks until Memorial Day. Every plan ends by 2027-05-31, and odd
cents go on the first payment. The form charges only the first payment. Nothing collects the
later ones yet; that is Step 6 (invoices with a payment schedule, see test A below). Until then
the plans should be switched off in the script (`plansOn: false`).

What follows from that:

- GoHighLevel charges whatever number is in the amount box. The check exists only in the
  browser. Our app must recompute the price and flag any difference.
- Members arrive as one block of text, one line each. They are not separate contacts.
- The form does not ask for an emergency contact, medical notes or birth dates.
- Prices live in the script, so our Pricing settings and the script must be kept the same by
  hand for now. Later the script can read prices from our app.
- The script was changed three times on 2026-12-30. Treat it as moving until someone says it is
  finished, and read it again before relying on anything above.

## What a registration looks like when it arrives (captured 2026-12-30)

Workflow "2027 registrations to sandbox (test)": trigger Form Submitted, form is "Swim Club
Memberships-2027 (LIVE)"; one Webhook step that posts to the sandbox with the club's secret.

A real delivery, with the personal details replaced, is in
`docs/integration/samples/registration-2027-pay-in-full.sample.json`. The parts that matter:

| Key | Example | Notes |
|---|---|---|
| `location.id` | `xEQAAncqyDgPvGDBuBWh` | picks the club |
| `contact_id` | | the payer's GoHighLevel contact |
| `first_name`, `last_name`, `full_name`, `email`, `phone` | | the payer |
| `address1`, `city`, `state`, `postal_code`, `country` | | |
| `Membership Type` | `New member, trial year` | ends with ` + part owner now` when ticked |
| `Membership Members` | see below | one person per line |
| `Adult Count`, `Child Count` | `2`, `2` | text |
| `Calculated Total` | `902.00` | what the form worked out, not what was paid |
| `Payment Plan`, `Due Today` | `Pay in full`, `902.00` | |
| `Payment Schedule` | `2026-12-30 = 902.00` | one line per payment |

The member list:

    Adult 1: Pat Sample (paying)
    Adult 2: Jo Sample, 3025550102
    Child 1: Ari Sample, age 12
    Child 2: Bea Sample, age 11
    Babysitter: Kim Helper

What the delivery does not hold:

- Proof of payment. No transaction id, no amount paid, no payment status.
- An id for the submission. `contact_id` is the person, and `date_created` is the day the
  contact was created, not the time of this submission.
- The answers of this submission as such. They are the contact's current field values, so a
  second submission from the same email overwrites them in GoHighLevel.
- `customData` and `triggerData` are empty. About sixty other keys are fields from other forms
  of the same account, all blank; intake must ignore them.

Decisions that follow:

- One membership per club, contact and season. A second delivery for the same contact never
  creates a second membership.
- A new membership waits as "awaiting payment" and is not active. A later piece confirms the
  payment from GoHighLevel's Payment Received trigger; that trigger's payload still has to be
  captured once.

The older form "Swim Club Memberships-2027 - TESTING ONLY" (`U5i3TTLaxYpXWWJpG6WR`) is a
prototype that saves nothing but the payment. Do not use it. The raw captures hold the tester's
home IP address and phone number, so only the scrubbed sample is in the repo.

Before registration opens for real: confirm the prices with the club, decide the payment plans,
switch the form's payment element from test to live, and point the workflow at production
instead of the sandbox.

## Two tests still to run (in Graylyn's test mode)

Test A — installments with auto-pay. Needed before Step 6.
1. Create a contact named "TEST Installments".
2. Create a $10 invoice for it with a two-part payment schedule and auto-pay on.
3. Pay the first part with Stripe's test card.
4. Confirm the second part is charged by itself on its date, and note which webhook events fire.
5. Refund one part and note what the invoice shows.

Test B — Rentals. Needed before Step 8.
1. Ask whether Rentals is on Venderly's plan and can be enabled for Graylyn.
2. If yes: one test booking with a 50% deposit and the balance set to auto-collect.

Both create test records in Graylyn's account, so they need Amar's or Ryan's go-ahead first.
