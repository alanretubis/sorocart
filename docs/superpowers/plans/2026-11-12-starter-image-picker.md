# Starter image picker implementation plan

Status: Implemented and reverified after Sentinel revisions; ready for fresh independent Sentinel QA at the current commit. The human approved the `.next-e2e` build and full UI checks. Codex is explicitly authorized to act as Forge for this task, superseding the original Claude-only restriction.

## Goal and scope

Let an owner choose existing bundled artwork for an Image block or Hero background while retaining the current image-address controls. This is the first picker slice of Phase 14 `feature/media-library` in [the roadmap](../../git-strategy.md), following [the richer UI and media proposal](2026-11-11-richer-ui-templates-and-identity-proposal.md).

Use only existing original SVG artwork from `public/media/` and `STARTER_MEDIA`. No uploads, new artwork, external image service, database migration, API endpoint, dependency or PWA cache change. Product images, promo rails, galleries, store identity and automatic images for new blocks remain later work.

## Approved experience

1. Image and Hero settings offer “Choose starter image” below the existing address field. It expands a labeled inline picker using existing Shadcn Button, Card and Label primitives and Tailwind, on desktop and phone.
2. All and Marketplace, Retail, Clothing, Cosmetics and Sports filters show 65 hero, promo and product pictures, excluding template thumbnails. Every card has a thumbnail and unique readable label derived from its artwork icon. Native radios provide selection and arrow navigation.
3. Opening preselects only an exact catalog address; external or empty addresses have no selection. Selection is local and pending until “Use image”. A hidden or failed choice cannot be applied. Filtering preserves a selection only while visible.
4. Applying writes the canonical `/media/.../*.svg` path through existing settings `onChange`, closes and returns focus to the opener. It does not independently save or publish.
5. Cancel, Escape inside the picker and toggling the opener closed discard pending choices and preserve the address. Escape does not close surrounding settings. Closed pickers have no focusable descendants.
6. Manual typing and clearing remain unchanged: Image stores an empty string; Hero removes optional `imageUrl`. Preserve authored alt, caption, aspect, alignment and all other properties. Do not invent descriptions.
7. Changing block or leaving settings discards pending state. Reopening reads the current draft value.
8. The responsive grid fits narrow settings containers. Reserve thumbnail space; lazy-load only when open. Failed thumbnails have readable fallbacks and disabled selection. Never fetch manually entered external addresses in the picker. No binary storage, precaching or IndexedDB writes.

## Implementation sequence

1. Derive a readonly typed selectable catalog from `STARTER_MEDIA` and existing icon helpers, with stable id, canonical path, collection, kind and display label. Keep art, generator and template output unchanged. Extend catalog tests for unique ids/paths, 65 entries, coverage, labels, files and accepted paths; retain SVG drift and size checks.
2. Implement `StarterImagePicker.tsx` with local expansion/filter/pending state and per-instance `useId` radio names. Cover staged apply, cancel/Escape/toggle, reopening/reset, filtering/hidden choices, external current addresses, image failure, multiple instances and keyboard/focus behavior in Jest and browser.
3. Wire Image/Hero setters with picker keyed by block identity. Preserve AddressField and server safety validation. Extend BlockSettings tests for exact property preservation, cancellation, manual input and clearing.
4. Add `tests/e2e/image-picker.spec.ts` with isolated owner fixtures: Image and Hero selection, save/reload/preview/publish, actual image load, published isolation until republish, pointer and keyboard, cancellation/focus/settings retention, closed-picker tab behavior, 375/1280 px overflow and scrolled actions, failed image recovery. Add light/dark open-picker accessibility scans at both configured widths without new exceptions.
5. Update [testing guidance](../../testing.md) with coverage and passing/failing regression examples. Mark only the Image/Hero picker slice complete in roadmap/proposal after implementation and verification; keep later integrations pending.

## Acceptance and validation

Every selectable image works for Image/Hero by pointer and keyboard. Only approved bundled paths are emitted; client/server validation stays effective. Pending choices never mutate the draft until applied, and unpublished edits never replace published images. Existing controls, authored properties, art, templates, database, uploads, offline storage and caches stay unchanged. No new accessibility violations or horizontal overflow.

Run focused Jest, TypeScript and hook checks first. `npm run test:ui` must pass before a UI commit; it includes TypeScript, Jest, isolated `sorocart_test` database setup and Playwright. The human approved the `.next-e2e` build and full UI checks. No container rebuild is planned. Never bypass the commit hook. Missing verification is BLOCKED, never PASS.

## Orca execution and handoff

Use isolated branch `feature/media-library-image-picker` at pinned immutable base `58886d1c6141a59579faf55d33b658a969bf8a03`. Do not modify or copy pending parent changes. Follow `.agents/workflow.md`, with the human's Codex-as-Forge override for this task. No helper workers. Commit intended source/tests/docs only after required checks pass. Fresh Codex/Sentinel independently reviews the exact committed base-to-head diff in another child worktree, within the three-cycle limit. Return actual commands, evidence and blockers; implementation is ready for independent QA, not a QA PASS. The human authorized a PR, but the coordinator requested Sentinel review before pushing or opening it. No merge or deployment is authorized.

## Implementation verification record

- Initial HEAD verified equal to the pinned base; child worktree initially clean. Implementation branch renamed as approved.
- Existing lockfile dependencies installed with `npm ci --ignore-scripts`; `npx prisma generate` generated the child-local client. No dependency manifests or artwork changed.
- Focused Jest command: `npm run test:ci -- --runTestsByPath src/lib/__tests__/starterMedia.test.ts src/components/builder/__tests__/StarterImagePicker.test.tsx src/components/builder/__tests__/BlockSettings.test.tsx` — PASS, 3 suites / 69 tests.
- `npx tsc --noEmit` — PASS after correcting three unsupported Testing Library query options identified by the initial type check.
- `npm run test:ui` — PASS after Sentinel revisions: `npx tsc --noEmit`, 65 Jest suites / 1187 tests, `sorocart_test` schema check, and Playwright (386 passed, 36 skipped; desktop and mobile projects). The existing Canvas test emits a duplicate `new-id` key warning.
- `npm run test:e2e -- --project=desktop --grep "Marketplace storefront|store with content asks|category chips filter|applying it builds|Retail: ticking|clicking a block selects|an edit is held|switching auto-save on|A11Y-007|Marketplace: applies"` — PASS, 11 tests.
- `npm run test:hooks` — PASS, 14 hook checks and 27 database-guard checks.
- `git diff --check` — PASS.
- `CI=1 npm run lint </dev/null` — unavailable: exits 1 at Next's ESLint setup prompt; the base has neither ESLint configuration nor a direct ESLint dependency. No configuration/dependencies were added.
- Sentinel found that block-close focus targeted an Edit button underneath the visible right pane and that hiding Settings retained the picker's staged state. Close/Escape now returns focus to the persistent settings toggle; the browser test confirms the target is visible and the center point is not occluded. Hiding the right pane unmounts block settings; the browser regression stages a different image, hides and reopens the pane, then confirms the saved draft image is preselected and the staged choice was discarded.
- The store-header tests no longer assume insertion order for default product queries, which have no specified order. The explicit price-ascending assertion still verifies the result order.
- Added a mobile-project touch-event regression for reordering blocks; its real touch drag passes at the phone viewport.
- Focused verification: page Jest suite PASS (1 suite / 38 tests); 11 targeted desktop/browser cases PASS on the initial overlay revision; exact Image Escape regression PASS (1 test); final focused set PASS (7 passed, 5 expected skips across projects); `npm run test:hooks` PASS (14 hook checks and 27 database-guard checks); `git diff --check` PASS.
- The final hook-enforced `npm run test:ui` passed; the revisions are ready for a new independent Sentinel review. Do not push/open the PR until the coordinator completes that review.
