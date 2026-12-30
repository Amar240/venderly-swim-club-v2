# Project rules for Claude Code — venderly-swim-club-v2

Multi-tenant swim-club platform (Splash Manager). Express + TypeScript + Prisma (Postgres),
React + Vite + Tailwind + shadcn frontend in `frontend/`. Design: `GRAYLYN_PLATFORM_ARCHITECTURE.md`.

## Hard safety rules
- Work ONLY on branch `v3`. Run `git branch --show-current` first; stop if it is not `v3`.
- NEVER touch, merge into, or push `main`. `main` is the live Wedgewood club.
- NEVER run commands against a production database or a live Stripe key. Local/test DB and Stripe test mode only.
- NEVER commit, push, or deploy. The developer does every git step by hand. When a piece is done,
  stop and print: files changed, the exact `git add` / `git commit` commands, and one line on what each does.
- Never put secrets, PINs, tokens, or member personal data in code, logs, tests, or commit messages.

## Engineering standards
- TypeScript strict; no `any`; async/await only.
- Validate every request body, param and query with zod. Throw `HttpError(status, CODE, message)`;
  never send raw errors. Responses use the envelope `{ status: "ok", data }`.
- Tenancy: every query on club data is scoped by the `clubId` from the verified token. Only code under
  `src/routes/platform.ts` and its handlers may read across clubs, and only behind `platformAuth`.
- Authorization is checked on the server for every route. Hiding a button is not security.
- Multi-row writes go in one `prisma.$transaction`.
- Migrations are additive and backwards compatible. Never edit or delete an existing migration.
- Every privileged platform action writes an audit row (who, what, target, when).
- Follow existing patterns before inventing new ones: `src/middleware/adminAuth.ts`,
  `src/handlers/admin.ts`, `tests/middleware/adminAuth.test.ts`, `tests/integration/adminStaff.test.ts`.
- Comment only non-obvious logic.

## UI rules (frontend work)
- `docs/design/DESIGN_SYSTEM.md` is the source of truth for look and behaviour. Read it before
  any frontend change. `docs/design/reference/*.html` are the approved mockups: match them.
- Use the design tokens (Tailwind theme / CSS variables). Never hard-code a hex value, font or
  one-off spacing in a component.
- Build from the shared components in `frontend/src/components/ui`. Extend one before creating a new one.
- Every screen ships with loading, empty, filtered-to-zero and error states, works by keyboard
  alone, and works at 375px wide.
- No new UI dependency without asking first.

## Definition of done for every piece
1. `npx tsc --noEmit` passes (and `cd frontend && npx tsc -b` for frontend work).
2. `npm test` passes; new behaviour has unit tests. API work also has integration tests (see `TESTING.md`).
3. `cd frontend && npm run lint` passes for frontend work.
4. No unrelated files changed. One piece = one small reviewable diff.
5. Finish with: what was built, what could break, the suggested commit message
   (subject + at most 3 body lines), and the exact next step.

## Teaching mode
The developer is learning. After the code, give a SHORT explanation of the key decision and why.
For any error, explain the root cause first, then the fix.
