# Phase 2 MVP Features Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Close the three gaps between what Phase 2 promises (`docs/concept.md`'s Store Builder feature list, `docs/git-strategy.md`'s `dnd-canvas`/`layout-persistence`/`theme-engine` scope) and what's actually usable today: a way to add/remove canvas blocks, real product management (with image URL and Stellar-asset pricing) behind the `PRODUCT_GRID` block, and a functioning `CONTACT_FORM` block — enough to demo a store owner building and populating a real store end-to-end.

**Architecture:** All additive to the existing Next.js app, built on the same patterns already in `src/hooks/useStoreLayout.ts` and `src/app/api/store/layout/route.ts` (publicKey-scoped REST routes backed by Prisma/Postgres, `upsert` on write so a brand-new wallet never 404s). No new libraries. No automated test framework exists in this codebase (confirmed in prior work on this repo) and this plan does not add one — verification is `tsc --noEmit`, a Docker boot check, and manual curl/UI checks, matching how every other change in this codebase has been verified so far.

**Tech Stack:** Next.js API routes, Prisma/PostgreSQL, Zustand (existing store only — no new global state), `@dnd-kit` (existing), Tailwind.

**Spec:** `docs/concept.md` (Store Builder feature list), `docs/git-strategy.md` (Phase 2 scope), `AGENTS.md` (coding standards), plus the chat decisions: click-to-add palette (not drag-from-sidebar), product images as a pasted URL (no file upload), Stellar-asset price stored as data only (no payment processing), contact form stores to Postgres (no email sending).

## Global Constraints

- Strict TypeScript, avoid `any` in all new code (`AGENTS.md`).
- No raw CSS; Tailwind utility classes only, matching existing component style (`AGENTS.md`).
- Zustand is for global store-builder state only; new product/contact-form UI state stays local `useState` (`AGENTS.md`).
- Stellar network interactions default to Testnet (`AGENTS.md`) — this plan only stores an asset code + amount as data; it makes no live Stellar network calls.
- All new data is scoped per `Store`, resolved from the connected wallet's `publicKey` through the existing `User`/`Store` Prisma models — no new auth mechanism.
- Schema changes are applied the same way the existing `User`/`Store` models are: edit `prisma/schema.prisma`, then `npx prisma db push` (no migration files exist in this repo; don't add a `prisma/migrations` directory).

## Review Focus

- Deleting every component on the canvas should leave a valid empty state (empty array), not throw or re-seed the Phase-1 defaults.
- Creating a product with a non-positive or non-numeric price should be rejected by the API with a 400, not silently stored as `NaN` or a negative price.
- Submitting the contact form with an empty name/message or a malformed email should be rejected (client AND server) with a visible error, not create a garbage row.
- Calling the products or contact API for a wallet that has never saved a layout (no `Store` row yet) must still work — `upsert` the `User`/`Store` the same way `POST /api/store/layout` already does, not 500 or 404.
- The `PRODUCT_GRID` and `CONTACT_FORM` blocks must still render correctly for a store that has zero products / has never received a submission (empty list, not an error state).

---

## Task 1: Component palette — add, remove, and thread `publicKey` into block renderers

**Files:**
- Create: `src/components/builder/ComponentPalette.tsx`
- Modify: `src/components/builder/Canvas.tsx`
- Modify: `src/components/builder/ComponentRenderer.tsx`

**Interfaces:**
- Consumes: `useStoreLayout(publicKey: string | null)` returning `{ components, setComponents, theme, setTheme, saveStore, isLoading }` (`src/hooks/useStoreLayout.ts`, existing); `StoreComponent`, `ComponentType`, `StoreTheme` (`src/types/store.ts`, existing).
- Produces: `ComponentPalette({ onAdd: (type: ComponentType) => void })` — a row of 4 add buttons. `ComponentRenderer`'s props become `{ component: StoreComponent; theme: StoreTheme; publicKey: string }` (adds `publicKey`, consumed by Tasks 3 and 4's block components). `Canvas`'s `SortableItem` gains an `onRemove: (id: string) => void` prop.

- [ ] **Step 1: Implement `ComponentPalette` in `src/components/builder/ComponentPalette.tsx`**

```tsx
interface ComponentPaletteProps {
  onAdd: (type: ComponentType) => void;
}
export const ComponentPalette = ({ onAdd }: ComponentPaletteProps) => { ... }
```
Render one button per `ComponentType` (`'HERO' | 'PRODUCT_GRID' | 'TEXT_BLOCK' | 'CONTACT_FORM'`), each calling `onAdd(type)`. Label them "Add Hero", "Add Product Grid", "Add Text Block", "Add Contact Form". Style with the same Tailwind patterns `ThemeEditor.tsx` uses (`bg-white rounded-2xl shadow-sm border border-slate-200 p-6` container, `bg-blue-600 text-white rounded hover:bg-blue-700` buttons).

- [ ] **Step 2: Add `handleAdd` and `handleRemove` to `Canvas.tsx`, render the palette and per-item remove button**

In `Canvas` (`src/components/builder/Canvas.tsx`), using the existing `components`, `setComponents`, `theme`, `saveStore` from `useStoreLayout`:

```tsx
const defaultPropsFor = (type: ComponentType): any => {
  switch (type) {
    case 'HERO': return { title: 'New Hero Title' };
    case 'TEXT_BLOCK': return { content: 'Edit this text...' };
    default: return {};
  }
};

const handleAdd = (type: ComponentType) => {
  const newComponent: StoreComponent = {
    id: crypto.randomUUID(),
    type,
    props: defaultPropsFor(type),
    position: components.length,
  };
  const updated = [...components, newComponent];
  setComponents(updated);
  saveStore(updated, theme);
};

const handleRemove = (id: string) => {
  const updated = components.filter((c) => c.id !== id);
  setComponents(updated);
  saveStore(updated, theme);
};
```

Render `<ComponentPalette onAdd={handleAdd} />` above the existing `<DndContext>`. Pass `onRemove={handleRemove}` and `publicKey` down to each `<SortableItem>`.

- [ ] **Step 3: Add a remove button to `SortableItem` and thread `publicKey` through to `ComponentRenderer`**

`SortableItemProps` gains `onRemove: (id: string) => void` and `publicKey: string`. Render a small "×" button (`className="text-red-400 hover:text-red-600 text-sm ml-2"`, `onClick={(e) => { e.stopPropagation(); onRemove(id); }}` — `stopPropagation` matters because the whole item is a drag handle via `{...listeners}`) next to the existing drag area, and pass `publicKey={publicKey}` into `<ComponentRenderer component={component} theme={theme} publicKey={publicKey} />`. `Canvas` already receives `publicKey` as its own prop — pass it straight through.

- [ ] **Step 4: Add `publicKey: string` to `ComponentRenderer`'s `Props` in `src/components/builder/ComponentRenderer.tsx`**

Accept the new prop (unused by the existing `HERO`/`TEXT_BLOCK` cases for now — Tasks 3 and 4 consume it in the `PRODUCT_GRID`/`CONTACT_FORM` cases).

- [ ] **Step 5: Verify types**

Run: `docker compose exec app npx tsc --noEmit` (start the stack first if it isn't running: `docker compose up -d`)
Expected: exit 0.

- [ ] **Step 6: Manual verification**

In the running app (`docker compose up --build -d`, then `http://localhost:3000`, connect a wallet): click each of the 4 "Add" buttons and confirm a new block appears at the bottom of the canvas; click the "×" on a block and confirm it's removed; remove every block and confirm the canvas renders an empty list without an error; reload the page and confirm the change persisted (via `/api/store/layout`).

- [ ] **Step 7: Commit**

```bash
git add src/components/builder/ComponentPalette.tsx src/components/builder/Canvas.tsx src/components/builder/ComponentRenderer.tsx
git commit -m "feat: add component palette for adding/removing canvas blocks"
```

## Task 2: Product management — Prisma model and API routes

**Files:**
- Modify: `prisma/schema.prisma`
- Create: `src/types/product.ts`
- Create: `src/app/api/store/products/route.ts`
- Create: `src/app/api/store/products/[id]/route.ts`

**Interfaces:**
- Consumes: existing `User`/`Store` Prisma models and the `prisma` client singleton (`src/lib/db/prisma.ts`, existing); the `upsert`-on-write pattern from `src/app/api/store/layout/route.ts`'s `POST` handler.
- Produces: `ProductDTO` type (`src/types/product.ts`) — `{ id: string; name: string; description: string | null; priceAmount: number; priceAssetCode: string; imageUrl: string | null; inventory: number }`. `GET /api/store/products?publicKey=...` → `200 { products: ProductDTO[] }` (empty array if no store yet). `POST /api/store/products` → body `{ publicKey: string; name: string; description?: string; priceAmount: number; priceAssetCode?: string; imageUrl?: string; inventory?: number }` → `201 { product: ProductDTO }` or `400 { error: string }`. `PATCH /api/store/products/[id]` → partial body of the same fields (minus `publicKey`) → `200 { product: ProductDTO }` or `404`. `DELETE /api/store/products/[id]` → `200 { success: true }` or `404`. Consumed by Task 3.

- [ ] **Step 1: Add the `Product` model to `prisma/schema.prisma`**

```prisma
model Product {
  id             String   @id @default(cuid())
  storeId        String
  store          Store    @relation(fields: [storeId], references: [id])
  name           String
  description    String?
  priceAmount    Float
  priceAssetCode String   @default("XLM")
  imageUrl       String?
  inventory      Int      @default(0)
  createdAt      DateTime @default(now())
  updatedAt      DateTime @updatedAt
}
```
Add `products Product[]` to the existing `Store` model.

- [ ] **Step 2: Push the schema**

Run: `docker compose up -d` (if not already running) then `docker compose exec app npx prisma db push`
Expected: `🚀 Your database is now in sync with your Prisma schema.`

- [ ] **Step 3: Define `ProductDTO` in `src/types/product.ts`**

```ts
export interface ProductDTO {
  id: string;
  name: string;
  description: string | null;
  priceAmount: number;
  priceAssetCode: string;
  imageUrl: string | null;
  inventory: number;
}
```

- [ ] **Step 4: Implement `GET`/`POST` in `src/app/api/store/products/route.ts`**

`GET`: read `publicKey` from the query string (400 if missing, matching `layout/route.ts`'s existing `GET` pattern). Find the `Store` via `prisma.store.findFirst({ where: { user: { publicKey } } })`; if none, return `{ products: [] }` with `200`. Otherwise `prisma.product.findMany({ where: { storeId: store.id } })`, map to `ProductDTO[]`.

`POST`: read `{ publicKey, name, description, priceAmount, priceAssetCode, imageUrl, inventory }` from the JSON body. Validate: `publicKey` and non-empty `name` required; `priceAmount` must be `typeof priceAmount === 'number' && Number.isFinite(priceAmount) && priceAmount > 0` — otherwise `400 { error: 'priceAmount must be a positive number' }`. On valid input, `upsert` the `User` and `Store` exactly like `layout/route.ts`'s `POST` does (empty `layout: []`/`theme: {}` on create, so a product can be added before any layout is ever saved), then `prisma.product.create` under that store with `priceAssetCode` defaulting to `'XLM'` and `inventory` defaulting to `0` when omitted. Return `201 { product: <DTO> }`.

- [ ] **Step 5: Implement `PATCH`/`DELETE` in `src/app/api/store/products/[id]/route.ts`**

`PATCH`: read the partial body (same fields as `POST` minus `publicKey`); if `priceAmount` is present, apply the same positive-number validation as Step 4. `prisma.product.update({ where: { id: params.id }, data: {...} })`; catch the "record not found" case (Prisma throws `P2025`) and return `404 { error: 'Product not found' }`. Return `200 { product: <DTO> }` on success.

`DELETE`: `prisma.product.delete({ where: { id: params.id } })`; same `P2025` → `404` handling. Return `200 { success: true }`.

- [ ] **Step 6: Manual verification of the Review Focus cases**

```bash
# No store yet for this key — GET should return an empty list, not 500
curl -s "http://localhost:3000/api/store/products?publicKey=GNEWTESTKEY"
# Expect: {"products":[]}

# Negative price rejected
curl -s -X POST -H "Content-Type: application/json" \
  -d '{"publicKey":"GNEWTESTKEY","name":"Bad","priceAmount":-5}' \
  http://localhost:3000/api/store/products
# Expect: HTTP 400

# Valid create, upserting the store on the fly
curl -s -X POST -H "Content-Type: application/json" \
  -d '{"publicKey":"GNEWTESTKEY","name":"Mug","priceAmount":12.5,"imageUrl":"https://example.com/mug.png"}' \
  http://localhost:3000/api/store/products
# Expect: HTTP 201, product.priceAssetCode == "XLM", product.inventory == 0

# List now returns it
curl -s "http://localhost:3000/api/store/products?publicKey=GNEWTESTKEY"
# Expect: products array with 1 item

# Delete it
curl -s -X DELETE "http://localhost:3000/api/store/products/<id-from-above>"
# Expect: {"success":true}
```

- [ ] **Step 7: Verify types**

Run: `docker compose exec app npx tsc --noEmit`
Expected: exit 0.

- [ ] **Step 8: Commit**

```bash
git add prisma/schema.prisma src/types/product.ts src/app/api/store/products
git commit -m "feat: add Product model and products CRUD API"
```

## Task 3: Product management — UI (manager panel + live product grid)

**Files:**
- Create: `src/hooks/useProducts.ts`
- Create: `src/components/builder/ProductManager.tsx`
- Create: `src/components/builder/ProductGridBlock.tsx`
- Modify: `src/components/builder/ComponentRenderer.tsx`
- Modify: `src/app/page.tsx`

**Interfaces:**
- Consumes: the products API from Task 2 (`GET`/`POST`/`DELETE /api/store/products[...]`); `ProductDTO` (`src/types/product.ts`); `ComponentRenderer`'s `publicKey` prop (Task 1).
- Produces: `useProducts(publicKey: string | null)` returning `{ products: ProductDTO[], isLoading: boolean, addProduct: (input: Omit<ProductDTO, 'id'>) => Promise<void>, removeProduct: (id: string) => Promise<void> }`. `ProductManager({ publicKey }: { publicKey: string })` — list + add form. `ProductGridBlock({ publicKey }: { publicKey: string })` — read-only grid of product cards.

- [ ] **Step 1: Implement `useProducts` in `src/hooks/useProducts.ts`**

Same shape as `useStoreLayout`: `useState<ProductDTO[]>([])`, `useState(true)` for loading, a `useEffect` keyed on `publicKey` that skips (sets `isLoading` false, returns) when `publicKey` is `null`, otherwise fetches `GET /api/store/products?publicKey=...` and sets `products`. `addProduct` POSTs, then re-fetches (or appends the returned `product` to state) and returns a rejected promise / throws on a non-2xx response so the caller can show an error. `removeProduct` calls `DELETE /api/store/products/${id}` then removes it from local state.

- [ ] **Step 2: Implement `ProductManager` in `src/components/builder/ProductManager.tsx`**

A panel (same Tailwind container style as `ThemeEditor.tsx`) with: a list of existing products (thumbnail from `imageUrl` if present else a placeholder block, name, `priceAmount priceAssetCode`, inventory count, a delete button calling `removeProduct`); a form below it with inputs for name (required), description, price amount (required, `type="number"`, reject submit client-side if not `> 0` and show an inline error), price asset code (text input, default value `"XLM"`), image URL, inventory (`type="number"`, default `0`); a submit button calling `addProduct`.

- [ ] **Step 3: Implement `ProductGridBlock` in `src/components/builder/ProductGridBlock.tsx`**

Calls `useProducts(publicKey)`. While loading, render a small loading placeholder. With zero products, render a friendly empty state ("No products yet — add some in the Product Manager."). Otherwise render a responsive grid (`grid grid-cols-2 md:grid-cols-3 gap-4`) of cards: image (or a gray placeholder box if `imageUrl` is null), name, `priceAmount priceAssetCode`, and inventory count.

- [ ] **Step 4: Wire `ProductGridBlock` into `ComponentRenderer`'s `'PRODUCT_GRID'` case**

Replace the current static placeholder block in `src/components/builder/ComponentRenderer.tsx`'s `PRODUCT_GRID` case with `<ProductGridBlock publicKey={publicKey} />` (the `publicKey` prop added in Task 1).

- [ ] **Step 5: Add a "Manage Products" panel to `src/app/page.tsx`**

In the `isConnected && layoutHook` block, below the existing `<ThemeEditor .../>` in the `lg:col-span-3` sidebar column, render `<ProductManager publicKey={publicKey!} />`.

- [ ] **Step 6: Verify types**

Run: `docker compose exec app npx tsc --noEmit`
Expected: exit 0.

- [ ] **Step 7: Manual verification**

In the browser, before adding any products: add a `PRODUCT_GRID` block for a wallet that has never had any products created (a fresh key, not `GNEWTESTKEY` from Task 2's curl tests) and confirm the friendly empty state renders instead of an error or a blank grid. Then: add 2-3 products via the Product Manager (one with an image URL, one without, one with `inventory: 0`); add a `PRODUCT_GRID` block via the Task 1 palette (or confirm the default-seeded one already shows them) and confirm the cards render with the right name/price/inventory and the placeholder box appears for the product with no image; delete a product from the manager and confirm it disappears from the grid on next load; try submitting the add-product form with a negative price and confirm the client-side error shows instead of a request going out.

- [ ] **Step 8: Commit**

```bash
git add src/hooks/useProducts.ts src/components/builder/ProductManager.tsx src/components/builder/ProductGridBlock.tsx src/components/builder/ComponentRenderer.tsx src/app/page.tsx
git commit -m "feat: add product manager and live product grid block"
```

## Task 4: Contact form — storage model, API, and real form fields

**Files:**
- Modify: `prisma/schema.prisma`
- Create: `src/app/api/store/contact/route.ts`
- Create: `src/components/builder/ContactFormBlock.tsx`
- Modify: `src/components/builder/ComponentRenderer.tsx`

**Interfaces:**
- Consumes: `ComponentRenderer`'s `publicKey` prop (Task 1); the `User`/`Store` upsert pattern (as used in Task 2).
- Produces: `POST /api/store/contact` → body `{ publicKey: string; name: string; email: string; message: string }` → `201 { success: true }` or `400 { error: string }`. `ContactFormBlock({ publicKey }: { publicKey: string })`.

- [ ] **Step 1: Add the `ContactSubmission` model to `prisma/schema.prisma`**

```prisma
model ContactSubmission {
  id        String   @id @default(cuid())
  storeId   String
  store     Store    @relation(fields: [storeId], references: [id])
  name      String
  email     String
  message   String
  createdAt DateTime @default(now())
}
```
Add `contactSubmissions ContactSubmission[]` to the existing `Store` model.

- [ ] **Step 2: Push the schema**

Run: `docker compose exec app npx prisma db push`
Expected: `🚀 Your database is now in sync with your Prisma schema.`

- [ ] **Step 3: Implement `POST` in `src/app/api/store/contact/route.ts`**

Read `{ publicKey, name, email, message }` from the JSON body. Validate: `publicKey` required; `name` and `message` must be non-empty after `.trim()`; `email` must match a basic pattern (`/^[^\s@]+@[^\s@]+\.[^\s@]+$/`). Any failure → `400 { error: string }` naming which field failed. On valid input, `upsert` the `User`/`Store` the same way Task 2's `POST /api/store/products` does, then `prisma.contactSubmission.create` under that store. Return `201 { success: true }`.

- [ ] **Step 4: Implement `ContactFormBlock` in `src/components/builder/ContactFormBlock.tsx`**

Local `useState` for `name`, `email`, `message`, a submission status (`'idle' | 'submitting' | 'success' | 'error'`), and an error message string. On submit: client-side re-validate the same three rules as Step 3 (empty check + email regex) and set `status: 'error'` with a message instead of fetching if they fail. Otherwise `POST` to `/api/store/contact` with `publicKey` plus the three fields; on `2xx` clear the fields and show a success message; on non-2xx or network failure, show the server's `error` (or a generic fallback) and keep the entered values.

- [ ] **Step 5: Wire `ContactFormBlock` into `ComponentRenderer`'s `'CONTACT_FORM'` case**

Replace the static placeholder in `src/components/builder/ComponentRenderer.tsx`'s `CONTACT_FORM` case with `<ContactFormBlock publicKey={publicKey} />`.

- [ ] **Step 6: Verify types**

Run: `docker compose exec app npx tsc --noEmit`
Expected: exit 0.

- [ ] **Step 7: Manual verification of the Review Focus cases**

Use a fresh key not touched by any earlier task's tests (e.g. `GCONTACTONLYKEY`), so the valid-submission case below also proves the no-store-yet upsert path independently of Task 2's tests:

```bash
# Empty message rejected
curl -s -w "\n%{http_code}\n" -X POST -H "Content-Type: application/json" \
  -d '{"publicKey":"GCONTACTONLYKEY","name":"A","email":"a@b.com","message":""}' \
  http://localhost:3000/api/store/contact
# Expect: 400

# Malformed email rejected
curl -s -w "\n%{http_code}\n" -X POST -H "Content-Type: application/json" \
  -d '{"publicKey":"GCONTACTONLYKEY","name":"A","email":"not-an-email","message":"hi"}' \
  http://localhost:3000/api/store/contact
# Expect: 400

# Valid submission — GCONTACTONLYKEY has no Store row yet, proving the upsert-on-write path
curl -s -w "\n%{http_code}\n" -X POST -H "Content-Type: application/json" \
  -d '{"publicKey":"GCONTACTONLYKEY","name":"A","email":"a@b.com","message":"hi"}' \
  http://localhost:3000/api/store/contact
# Expect: 201
```
In the browser: add a `CONTACT_FORM` block via the Task 1 palette, submit it with an empty message and confirm the inline client-side error (no network request needed to see it, but check the Network tab to confirm one wasn't sent), then submit a valid message and confirm the success state and that the fields clear.

- [ ] **Step 8: Commit**

```bash
git add prisma/schema.prisma src/app/api/store/contact src/components/builder/ContactFormBlock.tsx src/components/builder/ComponentRenderer.tsx
git commit -m "feat: add working contact form with Postgres-backed submissions"
```
