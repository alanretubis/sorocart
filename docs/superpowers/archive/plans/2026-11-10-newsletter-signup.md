# Newsletter Sign-up Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Let store owners add a newsletter sign-up block; visitors subscribe with an email, and the owner sees the subscriber count on the Dashboard.

**Architecture:** A new `NewsletterSubscription` table linked to a store, a small public API route (subscribe, and a count for the owner's Dashboard) and a `NEWSLETTER` block that follows the block recipe from the display blocks plan. The endpoint only accepts published stores and never creates users or stores. The draft preview shows the form but stores nothing.

**Tech Stack:** Next.js 14 route handlers, Prisma 5 + PostgreSQL, TypeScript (strict, no `any`), Tailwind, shadcn/Radix UI, Jest + Testing Library, Playwright.

**Spec:** `docs/superpowers/specs/2026-11-10-builder-layout-and-components-design.md`, Part 4, including its "Calls the writer made" 1. Depends on the wide builder layout plan and the display blocks plan (the block recipe, the library registry, the settings files).

## Global Constraints

- Branch `feature/newsletter-signup` from `develop` after the earlier plans have merged. Conventional commits. One commit per task; the pre-commit `npm run test:ui` runs, no bypass.
- Strict TypeScript, no `any`. Tailwind literals. shadcn primitives.
- **Schema change:** one new table and one relation on `Store`. Existing databases need a one-time `npx prisma db push` (the Docker app container's start command already runs it; run it by hand for any other database, including the browser-test database `sorocart_test` through `scripts/test-db.sh`). CI already syncs the schema before the browser tests. After the schema change run `npx prisma generate`.
- The endpoint is public and takes untrusted input: validate everything; never reveal whether an email is already subscribed; never create a user or store; cap the request body. Rate limiting is out of scope for this plan (the app has no shared mechanism) and is recorded as a follow-up in the PR description.
- Owner and visitor text is rendered only as React text. Emails are stored lower-cased and trimmed, at most 254 characters.
- Every user-visible change has a browser test. Screenshots are never committed. Docs never name any outside website or product.

## Review Focus

- **Duplicates.** The same email (in any letter case, with surrounding spaces) subscribing twice to one store stores one row and shows success both times; the same email on two stores stores two rows.
- **No side effects for strangers.** A sign-up for an unknown key or an unpublished store returns the same neutral 404, creates no `User` or `Store` row and stores nothing.
- **Hostile bodies.** A body over 2048 bytes gets 413; invalid JSON, a missing or non-string email, an email without a valid shape or over 254 characters gets 400; none of them touches the database.
- **Preview.** The draft preview and the builder canvas never store a sign-up; the preview says so.
- **Count and owner view.** The Dashboard count matches the stored rows, loads without blocking the page, and shows 0 for a store with none.

---

### Task 1: The table and the API route

**Files:**
- Modify: `prisma/schema.prisma`
- Create: `src/app/api/store/newsletter/route.ts`
- Test: `src/app/api/store/__tests__/newsletter.test.ts` (node environment docblock, mocking `@/lib/db/prisma` the way `layout.test.ts` and `published.test.ts` do)

**Interfaces:**
- Produces (schema): `model NewsletterSubscription { id String @id @default(cuid()); storeId String; store Store @relation(fields: [storeId], references: [id]); email String; createdAt DateTime @default(now()); @@unique([storeId, email]) }` and `newsletterSubscriptions NewsletterSubscription[]` on `Store`.
- Produces (route): `POST /api/store/newsletter` with JSON `{ publicKey: string; email: string }`: 201 `{ success: true }` for a new or already-subscribed email on a published store; 400 `{ error: 'A valid email is required' }` for a bad email or `{ error: 'Public key required' }`; 404 `{ error: 'Sign-ups are not available' }` for an unknown key or an unpublished store (`store.publishedLayout === null`), identical for both; 413 `{ error: 'Request too large' }` when the raw body exceeds 2048 bytes; 400 `{ error: 'Invalid request' }` for malformed JSON; 500 `{ error: 'Internal Server Error' }`. `GET /api/store/newsletter?publicKey=` returns `{ count: number }` (0 for an unknown store), like the contact route's GET.
- The email is normalized with `trim().toLowerCase()`; shape check is the contact route's pattern `/^[^\s@]+@[^\s@]+\.[^\s@]+$/` plus length at most 254. Storing uses an upsert on the (store, email) unique pair so a duplicate is not an error.

- [ ] **Step 1: Write the failing tests:** `201 and one stored row for a published store`; `a repeat in different case and spacing returns 201 and creates no second row`; `unknown key returns 404 and never calls user or store upsert/create` (assert the mocked `user.upsert`, `store.upsert` and `create` calls are zero); `unpublished store returns the identical 404 body`; `body over 2048 bytes returns 413 and touches nothing`; `malformed JSON returns 400`; `missing, non-string, malformed, and over-254-character emails return 400 and touch nothing`; `a missing publicKey returns 400`; `a database failure returns 500 without leaking the message`; `GET returns the count, and 0 for an unknown store`.
- [ ] **Step 2: Run to see them fail.** `npx jest src/app/api/store/__tests__/newsletter.test.ts`. Expected: FAIL (route missing).
- [ ] **Step 3: Implement** the schema change and the route. Read the body with `request.text()`, check its length before `JSON.parse`. Then run `npx prisma generate` and `npx prisma db push` against the dev database and `scripts/test-db.sh` for the test database.
- [ ] **Step 4: Run to see them pass.** Same command; then `npx tsc --noEmit`.
- [ ] **Step 5: Commit** `feat: add the newsletter subscription table and endpoint`.

### Task 2: The Newsletter block

**Files:** per the block recipe for `NEWSLETTER`: `NewsletterBlock.tsx` (client component), `settings/NewsletterSettings.tsx`, recipe files. Also modify `ComponentRenderer`, `StorefrontView` and `PreviewStorefront` to pass a `preview` flag.

**Interfaces:**
- Produces: `NewsletterProps { heading: string; intro: string; buttonLabel: string; successMessage: string }`; defaults `{ heading: 'Stay in the loop', intro: 'Get news about new products and offers.', buttonLabel: 'Subscribe', successMessage: 'Thanks for subscribing!' }`; heading at most `MAX_TITLE`, intro and `successMessage` at most `MAX_SUBTITLE`, `buttonLabel` at most `MAX_LABEL`. Library: group `forms`, name "Newsletter", label "Add Newsletter", keywords `email`, `subscribe`, `mailing list`, `signup`. Block name: `newsletter`. New optional prop `preview?: boolean` on `ComponentRenderer`, `StorefrontView` (set true by `PreviewStorefront`). `NewsletterBlock({ heading, intro, buttonLabel, successMessage, publicKey, interactive, preview })`.
- Behaviour: a visible label "Email address" and an input (`type="email"`, `maxLength={254}`, `autocomplete="email"`), the submit button with `buttonLabel`. Client-side shape check shows "Enter a valid email address." in a `role="alert"` and sends nothing. Submitting posts `{ publicKey, email }` to `/api/store/newsletter`; while pending the button is disabled and reads "Subscribing..."; 201 replaces the form with `successMessage` in a `role="status"`; 404/other failures show "We couldn't sign you up right now. Please try again." and keep the typed email. On the canvas (`interactive` false) the form is disabled with no network; in the preview (`preview` true) the form is disabled and a note reads "Sign-ups are turned off in the preview."

- [ ] **Step 1: Write the failing tests:** defaults; normalize repairs (missing fields to defaults); `validateContent` rejects over-long fields with the existing message pattern; renderer: `shows heading, intro, a labelled email field and the button`; `an invalid email shows the alert and sends nothing`; `a valid email posts the normalized body and shows the success message` (mock `fetch`); `a failed request shows the retry message and keeps the email`; `the button is disabled while pending`; `on the canvas nothing is sent and the form is disabled`; `in the preview nothing is sent and the note shows` (Review Focus 4); `the visitor's text is rendered as text`; `ComponentRenderer and StorefrontView pass preview through, and PreviewStorefront sets it`; settings tests for the four fields.
- [ ] **Step 2: Run to see them fail.** `npx jest src/lib/__tests__/storeContent.test.ts src/components`. Expected: FAIL.
- [ ] **Step 3: Implement** the recipe and the `preview` plumbing.
- [ ] **Step 4: Run to see them pass.** Same command; then `npx tsc --noEmit`.
- [ ] **Step 5: Commit** `feat: add the Newsletter block`.

### Task 3: Dashboard count, browser tests and docs

**Files:**
- Create: `src/hooks/useNewsletterSubscriberCount.ts` (same shape as `useContactSubmissionCount`)
- Modify: `src/components/builder/DashboardSummary.tsx` (new prop `newsletterSubscriberCount: number` and a tile "Newsletter subscribers"), `src/app/page.tsx` (call the hook once, pass the count)
- Modify: `tests/e2e/helpers/db.ts` (`deleteOwner` also deletes the owner's subscriptions before the store; `ownerRowCount` counts them; new `subscriberCount(publicKey)`)
- Create: `tests/e2e/newsletter.spec.ts`
- Modify: `docs/git-strategy.md` (mark `feature/newsletter-signup` under Phase 13), `docs/testing.md` (note the new table and the `prisma db push` step)
- Test: `src/hooks/__tests__/useNewsletterSubscriberCount.test.tsx`, `src/components/builder/__tests__/DashboardSummary.test.tsx` (extend)

**Interfaces:**
- Consumes: `GET /api/store/newsletter` (Task 1), `NEWSLETTER` block (Task 2).
- Produces: `useNewsletterSubscriberCount(publicKey: string | null): { count: number; isLoading: boolean }`.

- [ ] **Step 1: Write the failing tests:** hook: `fetches the count, clears it when the key changes, handles a failed request as 0 without throwing`; `DashboardSummary shows the Newsletter subscribers tile with the count and "..." while loading`; helpers: `fixtures.spec.ts` cleanup test extended so `deleteOwner` leaves no subscription rows; browser tests in `newsletter.spec.ts`: `a visitor subscribes to a published store and sees the success message; one row is stored`; `subscribing again with the same email in another case stores no second row and shows success` (Review Focus 1); `an invalid email shows the error and stores nothing`; `the preview shows the form disabled and stores nothing`; `a sign-up for an unpublished store returns 404 and creates no user or store rows` (a fresh key; `ownerRowCount` stays 0) (Review Focus 2); `an oversized body gets 413` (API request); `the builder Dashboard shows the subscriber count after a reload`; `axe: a store with the newsletter block has no violations in light and dark`.
- [ ] **Step 2: Run to see them fail.** `npx jest src/hooks src/components/builder/__tests__/DashboardSummary.test.tsx` and `npx playwright test newsletter fixtures`. Expected: FAIL.
- [ ] **Step 3: Implement** the hook, the tile, the page wiring and the helper changes.
- [ ] **Step 4: Run everything.** `scripts/test-db.sh && npx tsc --noEmit && npm run test:ci && npm run test:e2e`. Expected: all pass.
- [ ] **Step 5: Update the docs**, then commit `feat: show newsletter subscribers on the Dashboard, with browser tests and docs`.

---

## Follow-ups (not in this plan)

Rate limiting the public endpoint; letting the owner view or export subscribers; a confirmation email (double opt-in).
