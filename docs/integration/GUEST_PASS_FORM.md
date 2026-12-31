# Selling guest passes: the GoHighLevel form (test)

Piece 7.2b sells guest passes the same way registration works: a form in GoHighLevel takes the
payment, a workflow tells our app, and our app confirms the payment before the passes can be
used. This page is how to build the form and the workflow in Graylyn's sub-account, in test
mode. The Claude Code prompt is written after one real test purchase has been captured.

Prices: $10 adult, $5 child. They are typed into the form's script and must match the club's
Pricing page in Splash Manager. Our app works the total out again and flags a difference.

## 1. Three custom fields

In Graylyn's sub-account: Settings, Custom Fields, Add Field. Create three Single Line fields,
in the folder "Form | Swim Club Memberships-2027" or a new one, named exactly:

- `Guest Adult Passes`
- `Guest Child Passes`
- `Guest Pass Total`

## 2. The form

The quickest way is to copy the membership form, because its payment box is already set up the
way the script needs (test mode, "Other amount").

1. Sites, Forms, find "Swim Club Memberships-2027 (LIVE)", open its three-dot menu and choose
   Clone (or Duplicate).
2. Rename the copy `Guest Passes-2027 (TEST)`.
3. In the copy, delete these fields from the form: the address fields, Membership Type,
   Membership Members, Adult Count, Child Count, Calculated Total, Payment Plan, Due Today and
   Payment Schedule. Deleting them from the form does not delete them from the account.
4. Keep: Your Full Name, Your Email, Your Phone, the Custom HTML block, the payment box and
   the consent tick box.
5. Add the three new fields from step 1 to the form, anywhere below the Custom HTML block.
   Leave "Hidden" unticked; the script hides them.
6. Click the Custom HTML block, open its code editor, delete everything in it, and paste the
   whole of `docs/integration/guest-pass-form-block.html`.
7. Change the submit button's text to `Buy guest passes` and the form's heading to
   `Guest passes`.
8. Save.

The buyer must use the same email as on their membership. GoHighLevel then puts the purchase on
the same contact, which is how our app finds the household.

## 3. The workflow

1. Automation, Workflows, open "2027 registrations to sandbox (test)", three-dot menu, Duplicate.
2. Rename the copy `2027 guest passes to sandbox (test)`.
3. Change its trigger's form filter to `Guest Passes-2027 (TEST)`. Leave the Webhook step as it
   is for the first capture, then save and publish.

For the first capture the workflow posts to the registration address. Our app stores what
arrives and marks it failed as "not a registration", which is fine: the stored delivery is the
sample the prompt is written from. When 7.2b is built, the Webhook step's address changes to the
new guest-pass address.

## 4. Test purchase

Open the form's link, enter the test family's name and email, choose 2 adult and 1 child passes
(total $25), pay with the test card 4242 4242 4242 4242, and submit. Then download the newest
entry under "Registrations received" in the sandbox.

## What the script does

- Two steppers, adult and child, up to 20 each, with a running total.
- Fills the three fields and hides them, writes the total into the payment box and locks it.
- Refuses to submit with no passes chosen, or when a field or the payment box cannot be found,
  and says the card has not been charged.
