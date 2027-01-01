import dotenv from "dotenv";

dotenv.config({ path: ".env.local" });
dotenv.config();

const testUrl = process.env.DATABASE_URL_TEST;

if (!testUrl) {
  throw new Error(
    "DATABASE_URL_TEST is not set. Create the swimclub_test database and add " +
      "DATABASE_URL_TEST to your .env (same credentials as DATABASE_URL, database name swimclub_test)."
  );
}

if (!/\/swimclub_test(\?|$)/.test(testUrl)) {
  throw new Error(
    'SAFETY GUARD: DATABASE_URL_TEST must point at a database named exactly "swimclub_test". ' +
      "Refusing to run integration tests against anything else."
  );
}

// Point the app (Prisma) at the test database before any src module loads.
process.env.DATABASE_URL = testUrl;
process.env.APP_MODE = "full";
process.env.AI_MAPPING_ENABLED = "false";
process.env.PUBLIC_UPLOAD_ENABLED = "true";
process.env.WEBHOOK_SECRET = "test-webhook-secret";
process.env.JWT_SECRET = "test-jwt-secret";
process.env.LOGIN_CODE_SECRET = "test-login-code-secret";
process.env.AUTH_DEV_ECHO_CODES = "false";
// Blank, so a developer's own .env can never make a test send a real email.
process.env.SES_FROM_ADDRESS = "";
// Blank, so a confirmed payment sends no welcome email except in the tests that are about it.
process.env.MEMBER_SITE_URL = "";
process.env.DASHBOARD_URL = "";
delete process.env.MEMBER_EMAIL_VIA;
