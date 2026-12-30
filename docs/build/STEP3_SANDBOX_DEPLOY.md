# Step 3 — Deploy `v3` to the sandbox

Target: App Runner service `swim-club-v3-sandbox` (us-east-2), database `swimclub_sandbox`,
URL `https://ppzp8qkbhh.us-east-2.awsapprunner.com`. Nothing here touches `swim-club-v2-dev`
or the `swimclub` database.

Do not start until Step 2 is committed and its tests are green.

## Before the deploy

1. Take a snapshot of the RDS instance `swim-club-v2`, so there is a way back.
2. Email sending:
   - Allow `ses:SendEmail` on the role `swim-club-v3-sandbox-bedrock-role`.
   - SES in us-east-2 is in test mode: verify the sender address and every address that will
     receive a code, or request production access.
3. App Runner settings for `swim-club-v3-sandbox`:
   - Start command: `npm run start:app-runner` (today it is `node dist/server.js`, which skips
     the database migrations).
   - Maximum instances: 1.
   - Add environment variables, typed straight into the console:
     `LOGIN_CODE_SECRET` (new random value), `SES_FROM_ADDRESS`,
     `DASHBOARD_URL=https://ppzp8qkbhh.us-east-2.awsapprunner.com`.
   - Check `AUTH_DEV_ECHO_CODES` is not set.

## The deploy

4. Amar pushes the branch: `git push origin v3`. This is the first push of the local commits (16 from Step 1, plus Step 2 and the docs).
5. Start a deployment of `swim-club-v3-sandbox` from the console (auto-deploy is off).
6. In the deployment log, confirm five migrations ran:
   `add_platform_admin_and_audit_log`, `add_login_codes_and_account_password`,
   `add_sign_in_limits`, `add_club_webhook_secret`, `add_club_settings`. All five only add
   columns and tables.

## After the deploy

7. Open the URL: landing page loads, demo upload still works.
8. Create a home club called "Venderly" for platform admins, in `swimclub_sandbox` only.
9. Set `is_platform_admin = true` on your own staff row in `swimclub_sandbox` only (the SQL is at
   the end of the Step 1 file). Sign in at once and set the platform password.
10. From the Venderly workspace: create "Graylyn Crest Swim Club (test)", invite yourself as its
    admin at a second address, and confirm the invite email arrives and the sign-in works.
11. Staff PINs made before this deploy are 4 digits and no longer work: issue new ones.

## If something goes wrong

Redeploy the previous image from the App Runner console. The migrations only add things, so the
older code keeps working against the newer database. The snapshot from item 1 is the last resort.
