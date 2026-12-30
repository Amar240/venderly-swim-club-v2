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

## How the 2027 membership form sets the price

A Custom HTML block in the form holds a script. In the visitor's browser it:

1. Asks for the payer's age and up to seven more members (name, age, optional phone).
2. Counts adults (21 and over) and children (20 and under) and multiplies by prices typed into
   the script ($250 and $150, marked as placeholders).
3. Writes the total into GoHighLevel's "Other amount" payment box and locks the box.
4. Fills four hidden fields: "Membership Members" (one line per person), "Adult Count",
   "Child Count" and "Calculated Total".

What follows from that:

- GoHighLevel charges whatever number is in the amount box. The check exists only in the
  browser. Our app must recompute the price from the ages and flag any difference.
- Members arrive as one block of text, one line each:
  `1. Name, age 34, adult (primary/payer), phone`. They are not separate contacts.
- Prices live in the script, so a settings page cannot change them yet.
- There is no babysitter option and no choice to pay in installments.

Changes to ask Ryan for:

1. A fifth hidden field, "Membership Members JSON", filled by the same script with the member
   list as JSON. Text stays as the fallback.
2. A babysitter option ($100, one per family).
3. Later: the script reads prices from our app's public pricing address instead of fixed numbers.
4. Before registration opens: switch the form's payment element from test to live.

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
