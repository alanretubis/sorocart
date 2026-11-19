# Order Issues Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A signed-in shopper raises an issue on their own order and talks it through with the store; the owner answers and proposes a resolution from the order's card in Orders; the shopper confirms it, reopens it or withdraws it.

**Architecture:** Two new tables, `OrderIssue` and `OrderIssueMessage`, plus `Order.statusChangedAt`. Pure rules (window, limits, labels, the lines shown for events) live in `src/lib/issues/rules.ts` and are client-safe. `src/lib/issues/store.ts` holds every read and state change: each change is a conditional `updateMany`, opening locks the order row first, and reading an issue saves a lapsed auto-close and marks it read for the reader's side. Routes sit next to the existing order routes; the order page, My orders, the store header, checkout, the owner's Orders card and the builder toolbar show it.

**Tech Stack:** Next.js 14 App Router, Prisma 5 (Postgres), Tailwind/Shadcn, Jest + Testing Library, Playwright + axe.

**Spec:** `docs/superpowers/specs/2026-11-19-order-issues-design.md`

## Global Constraints

- Branch `feature/order-issues` from `origin/develop` (it carries both Phase 16 bullets, `feature/order-issues` and `feature/owner-issue-inbox`). Conventional commits ending `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`. The pre-commit hook runs `npm run test:ui` (a build) on every commit that touches `src/` or `tests/e2e`: it needs the owner's approval for this branch, and is never skipped.
- Schema change is additive only. Apply it to `sorocart_test` with `scripts/test-db.sh`; the local app database (`sorocart-local-db-1`) gets it from an approved `docker compose -p sorocart up -d --build -V --no-deps app`. Never `down -v`.
- Reasons (enum `IssueReason`, label): `NOT_ARRIVED` **Didn't arrive** · `WRONG_OR_DAMAGED` **Wrong or damaged item** · `PAYMENT` **Payment problem** · `REFUND` **Refund** · `OTHER` **Something else**.
- Outcomes (enum `IssueOutcome`, label): `REFUNDED` **Refunded** · `REPLACED` **Replaced or re-sent** · `EXPLAINED` **Explained, no change** · `OTHER` **Other**.
- Statuses `OPEN`, `PROPOSED`, `CLOSED`; `closeReason` `CONFIRMED`, `UNCONFIRMED`, `WITHDRAWN`. Status labels: Open → `Open`; PROPOSED → `Marked resolved`; CLOSED/CONFIRMED → `Resolved`; CLOSED/UNCONFIRMED → `Closed, unconfirmed`; CLOSED/WITHDRAWN → `Withdrawn`.
- Message text: trimmed, 1–1,000 characters, rendered as text (never `dangerouslySetInnerHTML`, never parsed as markup). Errors: `Write a message.`, `Keep your message under 1,000 characters.`
- Window: open-able while `PENDING`, or while `now < (statusChangedAt ?? updatedAt) + 15 days` for `FULFILLED`/`CANCELLED`. An existing issue is never cut off. Outside it: `Problems with this order can no longer be raised here.`
- At most one non-closed issue per order: a second open is 409 `This order already has an open issue.`
- Shopper limit: 30 text messages (opening counts; event lines do not) per account per store in any rolling 24 hours. Over it: 429 `You've sent a lot of messages today. Please try again tomorrow.` The owner is not limited.
- Auto-close: a `PROPOSED` issue closes as `CLOSED/UNCONFIRMED` at `autoCloseAt` = 7 days after the later of the proposal and the shopper's last text message. Saved only by a person's view (order page, owner card or list, My orders); the 30-second polls and the counts only compute it.
- Unread, one rule: an action by the SHOPPER (text, confirm, reopen, withdraw) sets `ownerUnread`; an action by the STORE (text, proposal) sets `shopperUnread`; SYSTEM (auto-close) sets neither. Viewing sets the viewer's flag false and its `…LastReadAt` to now.
- Event lines, shopper / owner wording: proposal `The store marked this resolved: {Outcome}` / `You marked this resolved: {Outcome}`; confirm `You said this fixed it` / `The shopper said this fixed it`; reopen `Reopened: not fixed` / `The shopper reopened this: not fixed`; withdraw `You withdrew this issue` / `The shopper withdrew this issue`; auto `Closed automatically after 7 days` (both).
- Author names: shopper sees `You` and `Store`; owner sees `Order.name` and `You`.
- Shopper copy: section heading `Problem with this order?`, button `Report a problem`, form labels `What went wrong?` (reason select) and `Message`, buttons `Send`, `Withdraw issue`, `That fixed it`, `Not fixed`; issue heading `Problem: {Reason} · {Status label}`; marker `New reply from the store`; My orders `Issue open`, `Issue · new reply`, `Issue · awaiting your answer`; checkout line `Problems with an order? You can raise them from your order page.`
- Owner copy: card section heading `Issue`, button `Mark resolved` with select `Outcome` and a required `Message`, button `Reply`, marker `New message`, filter `Issues ({k})`, toolbar link `Issues ({n})` to `/orders?filter=issues` (shown only when n > 0).
- Every new route `private, no-store` (via `apiRoute`), network-only in the service worker. Shopper routes follow `src/app/api/shopper/orders/[number]/route.ts` (`publishedStoreId`, `getShopperSession`, session's store must match, another account's order → 404) and call `requireOrigin` for writes. Owner routes call `requireStoreOwner` (it checks origin for writes); another store's order → 404.
- Shopper polls every 30 s while `document.visibilityState === 'visible'`, and on window `focus`; no other live updates.

## Review Focus

1. Two tabs open an issue on the same order at once: one issue, one 409. → Task 2 test that `openIssue` runs the order-row lock before the non-closed check, and Task 7 parallel `request.post` test.
2. The owner reads a thread at the moment the shopper sends a message: the new message must still show as unread. → Task 2 test that `readIssues` clears the flag *before* reading the messages, in one transaction.
3. A shopper writes "thanks" while a resolution is proposed: still `PROPOSED`, owner sees `New message`, `autoCloseAt` moves to 7 days after that message, the shopper sees the choice again. → Task 2 unit test, Task 7 browser test.
4. A shopper sends a message after the issue was closed (stale tab) or answers a proposal that was meanwhile reopened/auto-closed: 409, nothing written. → Task 2 tests on every transition's conditional `where`.
5. A message with `<script>`, `<b>`, a 1,000-character unbroken word, or only spaces: shown as literal text, wraps at 375 px, spaces-only refused. → Task 1 parse test, Task 5 component test, Task 7 overflow check.

---

### Task 1: Schema and issue rules

**Files:**
- Modify: `prisma/schema.prisma` (`Order.statusChangedAt`, `Order.issues`; `Store.issues`, `ShopperAccount.issues`; new models and enums)
- Create: `src/lib/issues/rules.ts`, `src/lib/issues/parse.ts`
- Test: `src/lib/issues/__tests__/rules.test.ts`, `src/lib/issues/__tests__/parse.test.ts`

**Interfaces:**
- Produces:
  - Prisma: enums `IssueReason`, `IssueOutcome` (values above), `IssueStatus { OPEN PROPOSED CLOSED }`, `IssueCloseReason { CONFIRMED UNCONFIRMED WITHDRAWN }`, `IssueAuthor { SHOPPER STORE SYSTEM }`, `IssueEvent { PROPOSED CONFIRMED REOPENED WITHDRAWN AUTO_CLOSED }`.
  - `model OrderIssue { id String @id @default(cuid()); orderId; order Order @relation(..., onDelete: Cascade); storeId; store Store; accountId; account ShopperAccount; reason IssueReason; status IssueStatus @default(OPEN); closeReason IssueCloseReason?; outcome IssueOutcome?; openedAt DateTime @default(now()); firstStoreReplyAt DateTime?; proposedAt DateTime?; autoCloseAt DateTime?; closedAt DateTime?; reopenCount Int @default(0); shopperLastReadAt DateTime?; ownerLastReadAt DateTime?; shopperUnread Boolean @default(false); ownerUnread Boolean @default(false); messages OrderIssueMessage[]; @@index([orderId, status]); @@index([storeId, status]); @@index([accountId, storeId]) }`
  - `model OrderIssueMessage { id String @id @default(cuid()); issueId; issue OrderIssue @relation(..., onDelete: Cascade); author IssueAuthor; event IssueEvent?; outcome IssueOutcome?; body String @default(""); createdAt DateTime @default(now()); @@index([issueId, createdAt]) }` — a text message has `event` null; an event line has `event` set and `body` '' except PROPOSED, whose `body` is the owner's explanation and `outcome` the chosen outcome.
  - `Order.statusChangedAt DateTime?`.
  - In `rules.ts` (client-safe: no Prisma, no `next/server`; the enums typed as string unions `IssueReasonName`, `IssueOutcomeName`, `IssueStatusName`, `IssueCloseReasonName`, `IssueEventName`): `REASONS: { value: IssueReasonName; label: string }[]`, `OUTCOMES` likewise, `ISSUE_WINDOW_DAYS = 15`, `AUTO_CLOSE_DAYS = 7`, `MESSAGE_LIMIT = 30`, `MESSAGE_MAX = 1000`, `MESSAGES` (the copy strings above as named constants), `issueWindowOpen(order: { status: OrderStatusName; statusChangedAt: Date | null; updatedAt: Date }, now: Date): boolean`, `autoCloseAt(proposedAt: Date, lastShopperMessageAt: Date | null): Date`, `statusLabel(status, closeReason): string`, `eventLine(event, outcome, viewer: 'SHOPPER' | 'OWNER'): string`, `authorName(author, viewer, shopperName: string): string`, `historyBadge(issue: { status; shopperUnread } | null): string | null`.
  - In `src/lib/issues/parse.ts` (server; `@/lib/auth/http` imports `next/server`, so these stay out of `rules.ts`): `parseMessage(input: unknown): string` (throws `ApiError(400, …)`), `parseReason(input: unknown): IssueReasonName`, `parseOutcome(input: unknown): IssueOutcomeName` (400 `Choose what went wrong.` / `Choose an outcome.`).

- [ ] **Step 1: Write the failing tests** — `parseMessage`: `'  hi  '` → `'hi'`; `''`, `'   '`, `5`, `null` → `Write a message.`; `'a'.repeat(1000)` passes; `'a'.repeat(1001)` → `Keep your message under 1,000 characters.`; `'<b>x</b>'` returned unchanged. `parseReason('REFUND')`; `parseReason('refund')`, `parseReason('X')` → 400. `issueWindowOpen`: PENDING created 400 days ago → true; FULFILLED with `statusChangedAt` 14d23h ago → true, exactly 15d ago → false; CANCELLED with `statusChangedAt` null and `updatedAt` 16d ago → false, 10d ago → true. `autoCloseAt(p, null)` = p + 7d; `autoCloseAt(p, p + 2d)` = p + 9d; a shopper message before the proposal does not move it. `statusLabel` for all five; `eventLine` for every event × viewer, with `Refunded` and `Replaced or re-sent`; `authorName('STORE','SHOPPER','Ann')` → `Store`, `authorName('SHOPPER','OWNER','Ann')` → `Ann`, own side → `You`. `historyBadge`: null → null; CLOSED → null; PROPOSED → `Issue · awaiting your answer` (wins over unread); OPEN unread → `Issue · new reply`; OPEN → `Issue open`.
- [ ] **Step 2: Run to see them fail** — `npx jest src/lib/issues` — Expected: FAIL (module missing).
- [ ] **Step 3: Implement** the schema and `rules.ts`; run `npx prisma generate` (no database change).
- [ ] **Step 4: Run to pass** — `npx jest src/lib/issues && npx tsc --noEmit` — Expected: PASS.
- [ ] **Step 5: Commit** — `feat: order issue schema and rules`

### Task 2: Issue store — open, read, shopper and owner actions, auto-close

**Files:**
- Create: `src/lib/issues/store.ts`, `src/lib/issues/__tests__/fakeIssueDb.ts`
- Modify: `src/lib/ownerOrders.ts` (`changeOrderStatus` sets `statusChangedAt: new Date()` in the same conditional update)
- Test: `src/lib/issues/__tests__/store.test.ts`, `src/lib/__tests__/ownerOrders.test.ts`

**Interfaces:**
- Consumes: Task 1 rules and Prisma types.
- Produces (all in `store.ts`; `now` is a parameter so tests control time):
  - `type Viewer = 'SHOPPER' | 'OWNER'`
  - `interface IssueMessageView { id: string; author: 'SHOPPER' | 'STORE' | 'SYSTEM'; event: IssueEventName | null; outcome: IssueOutcomeName | null; body: string; createdAt: string }`
  - `interface IssueView { id: string; reason: IssueReasonName; status: IssueStatusName; closeReason: IssueCloseReasonName | null; outcome: IssueOutcomeName | null; openedAt: string; proposedAt: string | null; closedAt: string | null; unread: boolean; messages: IssueMessageView[] }` — `unread` is the viewer's flag as it was *before* this view.
  - `interface IssueThread { issues: IssueView[]; canOpen: boolean; shopperName: string }` (newest issue first; `canOpen` = window open and no non-closed issue).
  - Shopper side, keyed by `{ accountId, storeId, number }` (an order not the account's → `ApiError(404, 'Order not found')`): `readShopperIssues(key, now, { save: boolean }): Promise<IssueThread>`, `openIssue(key, input: { reason: unknown; body: unknown }, now): Promise<IssueThread>`, `shopperMessage(key, body: unknown, now)`, `shopperAnswer(key, answer: 'confirm' | 'reopen' | 'withdraw', now)` — each write returns the fresh `IssueThread`.
  - Owner side, keyed by `{ publicKey, number }`: `readOwnerIssues(key, now, { save: boolean }): Promise<IssueThread>`, `ownerMessage(key, body: unknown, now)`, `proposeResolution(key, input: { outcome: unknown; body: unknown }, now)`.
  - `closeLapsedIssues(where: { storeId: string; accountId?: string; orderId?: string }, now: Date): Promise<void>` — used by the reads and by Task 3's lists.
  - Errors: no non-closed issue to act on, or a transition whose conditional `where` matched 0 rows → `ApiError(409, 'This issue has changed. Reload to see the latest.')`.

- [ ] **Step 1: Write the failing tests** (`fakeIssueDb` holds orders, issues, messages; records call order; its `$transaction` rolls back on throw; its `$queryRaw` accepts only `SELECT "id" FROM "Order" WHERE "id" = … FOR UPDATE` and records `order-lock`)
  - `openIssue`: creates the issue (OPEN, `ownerUnread: true`) and one SHOPPER text message; `order-lock` is recorded before the non-closed lookup (Review Focus 1); a second open → 409 `This order already has an open issue.`; after the first is CLOSED a new one opens; outside the window → 409 with the window message; another account's order → 404; the 31st text message in 24 h → 429 (30 earlier SHOPPER text rows within 24 h, event rows and rows 25 h old not counted, another store's rows not counted).
  - `shopperMessage`: on OPEN sets `ownerUnread`; on PROPOSED keeps PROPOSED, sets `ownerUnread`, and moves `autoCloseAt` to message time + 7d (Review Focus 3); on CLOSED → 409 and no row (Review Focus 4).
  - `ownerMessage`: sets `shopperUnread`; sets `firstStoreReplyAt` once (a second reply leaves it); unlimited (31 in a day pass); CLOSED → 409.
  - `proposeResolution`: OPEN → PROPOSED with `outcome`, `proposedAt`, `autoCloseAt = now + 7d`, one STORE `PROPOSED` event row carrying outcome and the explanation, `shopperUnread`; empty message → 400; already PROPOSED → 409.
  - `shopperAnswer`: confirm → CLOSED/CONFIRMED `closedAt`; reopen → OPEN, `reopenCount + 1`, `autoCloseAt` null; withdraw from OPEN and from PROPOSED → CLOSED/WITHDRAWN; confirm/reopen on OPEN → 409; each writes its SHOPPER event row and sets `ownerUnread`; any answer on CLOSED → 409 (Review Focus 4).
  - Auto-close: a PROPOSED issue past `autoCloseAt` read with `save: true` becomes CLOSED/UNCONFIRMED with one SYSTEM `AUTO_CLOSED` row and neither unread flag changed by it; read with `save: false` shows it CLOSED/UNCONFIRMED in the view but stores nothing; two saves write one SYSTEM row.
  - Reads: `readShopperIssues(save: true)` returns `unread: true` then sets `shopperUnread` false and `shopperLastReadAt`; the flag update is recorded **before** the messages are read, inside one transaction (Review Focus 2); `save: false` changes nothing; the owner read mirrors it; the owner's `shopperName` is `Order.name`.
  - `changeOrderStatus` sets `statusChangedAt` on fulfil and on cancel; a refused (409) change leaves it.
- [ ] **Step 2: Run to see them fail** — `npx jest src/lib/issues src/lib/__tests__/ownerOrders.test.ts` — Expected: FAIL.
- [ ] **Step 3: Implement** — every transition is `updateMany({ where: { id, status: <expected> }, data })` checked for `count === 1` before its message row is written, inside one `$transaction`; the order lock is `` tx.$queryRaw`SELECT "id" FROM "Order" WHERE "id" = ${orderId} FOR UPDATE` ``. Reads: in one transaction, run `closeLapsedIssues` (if saving), then the flag update, then select issues with messages ordered by `createdAt, id`.
- [ ] **Step 4: Run to pass** — `npx jest && npx tsc --noEmit` — Expected: PASS.
- [ ] **Step 5: Commit** — `feat: open, answer and resolve order issues`

### Task 3: Issues in the lists and the counts

**Files:**
- Modify: `src/lib/issues/store.ts`, `src/lib/shopper/orderHistory.ts`, `src/lib/shopper/orderStatus.ts`, `src/lib/ownerOrders.ts`
- Test: `src/lib/issues/__tests__/store.test.ts`, `src/lib/shopper/__tests__/orderHistory.test.ts` (create if missing), `src/lib/__tests__/ownerOrders.test.ts`

**Interfaces:**
- Consumes: `closeLapsedIssues`, `historyBadge` (Tasks 1–2).
- Produces:
  - `OrderSummary` gains `issueBadge: string | null` (from the order's newest issue). `listShopperOrders` calls `closeLapsedIssues({ storeId, accountId }, now)` first.
  - `OwnerOrderView` gains `issue: { status: IssueStatusName; closeReason: IssueCloseReasonName | null; reason: IssueReasonName; unread: boolean } | null` (the newest issue). `listOwnerOrders` calls `closeLapsedIssues({ storeId }, now)` first, and its `orders` are the newest 200 **plus** every older order with a non-closed issue, newest first; it returns `issueCount: number` (orders with a non-closed issue) and `unreadIssueCount: number`. `truncated` still means more than 200 orders exist.
  - `shopperIssueAlert(accountId: string, storeId: string, now: Date): Promise<boolean>` — true when any non-closed issue has `shopperUnread` or is PROPOSED (lapsed ones computed as closed, not saved).
  - `ownerIssueCounts(publicKey: string, now: Date): Promise<{ unread: number; open: number }>` — `unread` = non-closed issues with `ownerUnread`; `open` = non-closed issues; lapsed PROPOSED computed as closed, not saved.
- [ ] **Step 1: Write the failing tests** — My orders: badges for OPEN, unread, PROPOSED, CLOSED (null), no issue (null); a lapsed proposal is saved closed by the list. Owner list: an order with an OPEN issue older than the newest 200 is included and `issueCount` counts it, `truncated` true; a CLOSED issue's old order is not added; `unreadIssueCount` matches `ownerIssueCounts().unread`. Counts: an unread OPEN issue counts; an unread CLOSED one does not; a lapsed PROPOSED one does not count in `open` and is not saved.
- [ ] **Step 2: Run to see them fail** — `npx jest src/lib/issues src/lib/shopper src/lib/__tests__/ownerOrders.test.ts` — Expected: FAIL.
- [ ] **Step 3: Implement** — the counts use `count` with `status: { in: ['OPEN','PROPOSED'] }` and exclude PROPOSED with `autoCloseAt <= now` via `NOT`.
- [ ] **Step 4: Run to pass** — `npx jest && npx tsc --noEmit` — Expected: PASS.
- [ ] **Step 5: Commit** — `feat: issue markers in order lists and counts`

### Task 4: Routes and caching

**Files:**
- Create: `src/app/api/shopper/orders/[number]/issue/route.ts` (GET read, POST open), `src/app/api/shopper/orders/[number]/issue/messages/route.ts` (POST), `src/app/api/shopper/orders/[number]/issue/answer/route.ts` (POST), `src/app/api/shopper/issues/route.ts` (GET alert), `src/app/api/store/orders/[number]/issue/route.ts` (GET), `src/app/api/store/orders/[number]/issue/messages/route.ts` (POST), `src/app/api/store/orders/[number]/issue/propose/route.ts` (POST), `src/app/api/store/issues/route.ts` (GET counts)
- Modify: `next.config.js` (`/api/store/issues` in the `no-store` header list and the network-only rule; the rest is already covered by `/api/shopper/:path*` and `/api/store/orders/:path*`)
- Test: `src/app/api/shopper/__tests__/issue-routes.test.ts`, `src/app/api/store/__tests__/issue-routes.test.ts`

**Interfaces:**
- Consumes: Task 2–3 functions.
- Produces:
  - Shopper (store key in `?store=` for GET, in the body as `store` for POST): `GET …/issue?store=&poll=1` → `IssueThread` (`poll=1` → `save: false`, otherwise `save: true`); `POST …/issue` `{ store, reason, body }` → 201 `IssueThread`; `POST …/issue/messages` `{ store, body }` → `IssueThread`; `POST …/issue/answer` `{ store, answer }` → `IssueThread` (any other `answer` → 400 `Choose an answer.`); `GET /api/shopper/issues?store=` → `{ alert: boolean }`.
  - Owner: `GET /api/store/orders/{n}/issue[?poll=1]` → `IssueThread`; `POST …/messages` `{ body }`; `POST …/propose` `{ outcome, body }`; `GET /api/store/issues` → `{ unread, open }`.
  - Bodies read with `readJson(request, 4096)`; only the named fields are read.
- [ ] **Step 1: Write the failing tests** (mock `@/lib/issues/store` like `src/app/api/store/__tests__/orders.test.ts` mocks `ownerOrders`) — every route: `Cache-Control: private, no-store`; shopper: no session → 404 on the order issue routes and 401 on `/api/shopper/issues`; a session for another store → 404; a non-numeric number → 404; unpublished store → 404; POST without same origin → 403 and the store function not called; extra fields (`status`, `accountId`, `author`) ignored — the store function gets only the named ones. Owner: no wallet session → 401; POST without origin → 403; `poll=1` passes `save: false`.
- [ ] **Step 2: Run to see them fail** — `npx jest src/app/api` — Expected: FAIL.
- [ ] **Step 3: Implement** — follow the existing order routes' shape; `now = new Date()` in the route.
- [ ] **Step 4: Run to pass** — `npx jest && npx tsc --noEmit && npm run lint` — Expected: PASS.
- [ ] **Step 5: Commit** — `feat: order issue routes for shoppers and owners`

### Task 5: The shopper's side — order page, My orders, header, checkout

**Files:**
- Create: `src/components/storefront/OrderIssuePanel.tsx`, `src/components/storefront/IssueConversation.tsx` (shared by Task 6), `src/hooks/useVisiblePoll.ts`
- Modify: `src/components/storefront/OrderConfirmation.tsx` (panel after Items/Delivery, full width), `src/components/storefront/OrderHistory.tsx` (badge per row), `src/components/storefront/ShopperHeaderControls.tsx` (dot on My orders), `src/components/storefront/CheckoutForm.tsx` (reassurance line under the order summary)
- Test: `src/components/storefront/__tests__/OrderIssuePanel.test.tsx`, `src/components/storefront/__tests__/IssueConversation.test.tsx`, `src/hooks/__tests__/useVisiblePoll.test.tsx`, existing `OrderHistory`, `ShopperHeaderControls` (create if missing) and `CheckoutForm` tests

**Interfaces:**
- Consumes: Task 4 shopper routes; `eventLine`, `authorName`, `statusLabel`, `REASONS`, `OUTCOMES` (Task 1); `IssueThread` types (import type only).
- Produces:
  - `useVisiblePoll(fn: () => void, ms: number, enabled: boolean): void` — runs `fn` every `ms` while visible and on window `focus`; nothing while hidden.
  - `<IssueConversation messages={IssueMessageView[]} viewer="SHOPPER" | "OWNER" shopperName={string} />` — an `<ol>` of messages: author name, date, body as text with `whitespace-pre-wrap [overflow-wrap:anywhere]`; event rows as the event line (PROPOSED also shows its explanation).
  - `<OrderIssuePanel publicKey number />`.
- Behaviour pinned:
  - No issue, `canOpen` → heading `Problem with this order?` and `Report a problem`, which reveals the reason select, the message box and `Send`; open issue → `Problem: {Reason} · {Status}` heading, `New reply from the store` (a `role="status"` line) when `unread`, the conversation, a reply box with `Send`, `Withdraw issue` (AlertDialog confirm); PROPOSED → a box `The store marked this resolved: {Outcome}` with `That fixed it` and `Not fixed`, also shown after the shopper writes while PROPOSED; CLOSED → read-only conversation and, when `canOpen`, `Report a problem` again; no issue and not `canOpen` → the window message. Earlier closed issues sit below in `<details>` with summary `Earlier problem: {Reason} · {Status}`.
  - Errors (400/409/429) show in a `role="alert"` linked to the message box; the typed text is kept. A 409 also re-reads the thread.
  - First load uses the plain GET; the poll uses `?poll=1`.
  - Header: when `GET /api/shopper/issues` says `alert`, the My orders control and the account panel's My orders link show a dot (`aria-hidden`) and their accessible name becomes `My orders (new reply)`; polled with `useVisiblePoll`.
- [ ] **Step 1: Write the failing tests** — panel: each state above renders its copy; opening posts `{ store, reason, body }` and shows the thread; `<img src=x onerror=…>` and `<b>bold</b>` bodies render as text (no `img`/`b` element); 429 shows the limit message in an alert and keeps the text; `That fixed it` posts `answer: 'confirm'`; the poll does not run while `visibilityState` is `hidden`. History: each badge text appears on its row. Header: dot and `My orders (new reply)` when alert, plain `My orders` otherwise. Checkout: the reassurance line is in the order summary.
- [ ] **Step 2: Run to see them fail** — `npx jest src/components/storefront src/hooks/__tests__/useVisiblePoll.test.tsx` — Expected: FAIL.
- [ ] **Step 3: Implement** — Shadcn `Button`, `Select`, `Textarea` (add the Shadcn textarea if the project has none), `AlertDialog`; the panel uses the order page's `subCard` style; fixed slate colours like the rest of the order page.
- [ ] **Step 4: Run to pass** — `npx jest && npx tsc --noEmit && npm run lint` — Expected: PASS.
- [ ] **Step 5: Commit** — `feat: shoppers raise and follow issues from their order page`

### Task 6: The owner's side — Issue section, filter, toolbar count

**Files:**
- Create: `src/components/builder/OwnerIssueSection.tsx`, `src/hooks/useIssueCount.ts`
- Modify: `src/components/builder/OrdersPanel.tsx` (section on each card with an issue; `Issues ({k})` filter; `initialFilter` prop), `src/app/orders/page.tsx` (`?filter=issues` → `initialFilter="ISSUES"`), `src/app/page.tsx` (toolbar `Issues ({n})` after Orders), `src/hooks/useOrders.ts` (carry `issueCount`, `unreadIssueCount`)
- Test: `src/components/builder/__tests__/OwnerIssueSection.test.tsx`, `src/components/builder/__tests__/OrdersPanel.test.tsx`, `src/hooks/__tests__/useIssueCount.test.tsx`, `src/hooks/__tests__/useOrders.test.tsx`, `src/app/__tests__/page.test.tsx`, `src/app/orders/__tests__/page.test.tsx`

**Interfaces:**
- Consumes: Task 4 owner routes, `IssueConversation`, `useVisiblePoll` (Task 5), `OwnerOrderView.issue` (Task 3).
- Produces: `useIssueCount(publicKey: string | null): { unread: number; open: number }` (polls `GET /api/store/issues` every 30 s while visible); `<OwnerIssueSection publicKey number summary={OwnerOrderView['issue']} />`.
- Behaviour pinned:
  - The card shows `Issue` with `{Reason} · {Status}` and `New message` when `summary.unread`; a `Show conversation` button (`aria-expanded`) loads the thread (marks it read; `New message` goes) and polls it with `?poll=1` while open; a reply box with `Reply`; while OPEN, `Mark resolved` reveals `Outcome` select + required `Message` + `Mark resolved` submit; while PROPOSED, `Waiting for the shopper to confirm.`; CLOSED is read-only.
  - The filter row gains `Issues ({k})` showing orders whose `issue` is non-closed; toolbar link `Issues ({n})` appears when `unread > 0` and opens `/orders?filter=issues` with that filter pressed.
- [ ] **Step 1: Write the failing tests** — section: each status's controls; replying posts `{ body }`; proposing without a message shows `Write a message.` without a request; proposing posts `{ outcome, body }` and shows `Waiting for the shopper to confirm.`; the shopper's name from the thread labels their messages; bodies render as text. Panel: `Issues (1)` filters to the one order with an open issue. Toolbar: `Issues (2)` when 2 unread, no link at 0. Orders page: `?filter=issues` starts on Issues.
- [ ] **Step 2: Run to see them fail** — `npx jest src/components/builder src/hooks src/app` — Expected: FAIL.
- [ ] **Step 3: Implement** — the builder toolbar row keeps its `pl-[19rem]` rule; the section uses the card's existing slate colours.
- [ ] **Step 4: Run to pass** — `npx jest && npx tsc --noEmit && npm run lint` — Expected: PASS.
- [ ] **Step 5: Commit** — `feat: owners answer and resolve order issues from Orders`

### Task 7: Browser tests and docs

**Files:**
- Create: `tests/e2e/order-issues.spec.ts`
- Modify: `tests/e2e/helpers/db.ts` (`ageOrderStatusChange(publicKey, number, days)`, `lapseIssueProposal(publicKey, number)`), `tests/e2e/shopper-caching.spec.ts`, `docs/shopper-cart-and-orders.md`, `docs/owner-orders.md`, `docs/git-strategy.md` (Phase 16 bullet marked built), the spec's status line
- Test: the files above

**Interfaces:**
- Consumes: Tasks 1–6; `publishShop`, `placeShopperOrderKeepingSession`, `signInShopper`, `newShopperContext`, the `owner` fixture, `formatViolations`, `noHorizontalOverflow`, `setColorScheme`.

- [ ] **Step 1: Write the browser tests**
  - The full loop: a shopper reports `Didn't arrive` on their order; the owner's toolbar shows `Issues (1)`, the card shows `New message`; the owner replies and marks it resolved as `Replaced or re-sent`; the shopper's My orders row says `Issue · awaiting your answer` and the header shows `My orders (new reply)`; the shopper clicks `That fixed it`; both sides show `Resolved`.
  - `Not fixed` reopens (owner sees `New message`, `Open`); a shopper message during PROPOSED keeps it PROPOSED and the choice shows again (Review Focus 3); `Withdraw issue` closes it as `Withdrawn`.
  - Auto-close: `lapseIssueProposal`, then the shopper opens the order page → `Closed, unconfirmed` and `Closed automatically after 7 days`.
  - Window: `ageOrderStatusChange` to 16 days after fulfilment → the window message and no `Report a problem`; 14 days → the button shows.
  - Privacy: another shopper of the same store and another owner get 404 for the issue routes and see nothing; two parallel opens → statuses `[201, 409]` (Review Focus 1).
  - A message `<b>x</b>` plus a 1,000-character unbroken word shows literally and causes no horizontal overflow at 375 px (Review Focus 5).
  - axe in light and dark on the order page with an issue (OPEN and PROPOSED) and on `/orders?filter=issues`.
  - `shopper-caching.spec.ts`: `/api/shopper/orders/{n}/issue`, `/api/shopper/issues` and `/api/store/issues` are never in the service-worker cache.
- [ ] **Step 2: Run them** — `bash scripts/test-db.sh && npx playwright test tests/e2e/order-issues.spec.ts tests/e2e/shopper-caching.spec.ts` — Expected: PASS.
- [ ] **Step 3: Docs** — what shoppers and owners can do, the rules (window, limits, auto-close, unread), the schema change and how to apply it; Phase 16 bullet; spec status `built`.
- [ ] **Step 4: Commit** — `test: browser tests and docs for order issues`
