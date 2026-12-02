# Store-Type Templates and Starter Media: Design

> **Status:** Approved and built by `feature/store-type-templates`: the template collection, the picker, the bundled starter pictures and the optional sample products. The builder image picker and uploads (the rest of `feature/media-library`) are not part of this design and remain proposed.
> **Roadmap:** `docs/git-strategy.md`, Phase 13 `feature/marketplace-template-v2` and Phase 14 `feature/store-type-templates` and `feature/media-library` (this design builds a first, small part of both).

## Intent

A new owner should start from a store that already looks like their kind of business, not from one generic layout. They pick from a collection of templates suited to a business or goal, apply one, and edit from there. The first collection covers Retail, Clothing, Cosmetics and Sports, alongside the existing Marketplace and Blank. Every template uses the blocks that now exist (hero, product row, promo rail, feature strip, testimonials, FAQ, newsletter, footer and so on) and looks finished on first view, including the pictures.

## Goals

- A picker that shows the collection as a grid of cards with a small preview on each, and filter chips along the top. (Chosen by the owner of this project from two mockups.)
- Six choices: **Retail**, **Clothing**, **Cosmetics**, **Sports**, **Marketplace** (rebuilt on the new blocks, replacing the old plain layout) and **Blank**. More templates later must be cheap: a template is data in code, not new UI.
- Each template is a complete, editable store: its own theme (colours and font), pages (Home, Shop, About, Contact, plus anything a type needs), navigation, a home page arranged for that business, and placeholder wording that fits.
- Original placeholder pictures, made by us as SVG artwork and bundled with the app: hero banners, promo-card pictures and product pictures, tinted to each template. No third-party images and nothing to license.
- Optional sample products per template, offered as a checkbox in the picker (ticked by default, the owner can untick). They are clearly marked as samples and are ordinary products afterwards.

## Non-goals

- Real photographs, an image upload feature, or a full media library with a picker inside the builder (later Phase 14 work). Owners keep replacing pictures by pasting an address, as today.
- Changing the shared look of blocks (shadows, hover effects). That is `feature/rich-ui-polish`.
- Store name, logo and favicon. That is `feature/store-identity`.
- A template marketplace or user-made templates.
- Changing checkout, payments or contracts.

## Anti-goals (would be a failure even if it technically works)

- A template that silently replaces or mixes into an owner's real work. Applying over a store that has content keeps today's rule: it asks first.
- Sample products that could be mistaken for real stock, or that get added to a store that already has products.
- Placeholder art that fails contrast: text over a picture stays readable (4.5:1) in every template, in light and dark.
- A broken template: each one must apply, publish and pass the accessibility scans.

## The picker (decided)

Card grid with filter chips, replacing the current short list in `TemplatePicker`.
- Chips: All, General, Fashion, Beauty, Sports. Each template belongs to one category (Retail and Marketplace: General; Clothing: Fashion; Cosmetics: Beauty; Sports: Sports; Blank shows under All only). **My call:** these category names.
- Each card: a small preview picture, the name, a one-line description, and an Apply action. **My call:** the preview is a static illustrated thumbnail per template (bundled), not a live render of the template.
- Below the grid, one checkbox "Add sample products" (ticked by default), shown only when the store has no products yet. **My call:** it is hidden, not disabled, when the store already has products.
- Keyboard and screen reader: chips are a labelled group of toggle buttons; cards are reachable in order; the result count is announced when a chip changes the list. The grid is responsive down to a phone width with no sideways page scroll.
- The existing rules stay: an empty store shows the picker outright; a store with content only gets a button, and replacing asks first.
- As built: each card is a radio and the picker has one Apply button below the grid (not an Apply action per card), so arrow keys move between cards and Apply acts on the chosen one.

## Templates (my calls, for approval)

Each template is a `StoreTemplate` (id, name, description, category, preview, `build(newId)` and optional `sampleProducts`). Block choices below are a starting point; the builder decides exact copy and spans.

| Template | Theme direction | Home page arranged as |
|---|---|---|
| Retail | Clean neutral, one strong accent, a clear sans-serif | Hero with a shop button, promo rail of departments, product row of picks, feature strip (delivery, returns, support), newsletter, footer |
| Clothing | Warm light background, dark text, a serif or soft font for headings | Large hero, promo rail of collections, product row of new arrivals, gallery (lookbook), testimonials, newsletter, footer |
| Cosmetics | Soft pastels, gentle contrast kept at 4.5:1 | Hero, feature strip (cruelty-free, ingredients, shipping), product row, testimonials, FAQ, newsletter, footer |
| Sports | High-contrast dark or bold primary, energetic accent | Hero, promo rail by sport, product row of best sellers, notice banner for a sale, feature strip, newsletter, footer |
| Marketplace (rebuilt) | Keep the current navy and grey look | The current hero and product grid with search, plus a promo rail and a product row of deals, footer. Stays the default template id (`marketplace`) |
| Blank | Default theme | Empty, as today |

Every template gets a Home, a Shop (a product grid with search), an About, a Contact (with the contact form) and a navigation linking them, using the page and link helpers the current template uses. Pages and links are created with fresh ids each time, as today.

## Starter media (decided: generated SVG)

- Original SVG pictures drawn in code and committed under `public/` in a media folder, a few per template: one hero, about four promo-card pictures, and about eight product pictures. Soft colour fields with simple shapes and icons (a garment, a bottle, a ball, a bag), tinted from each template's theme. They read as tasteful placeholders, not as photographs.
- **Constraint to resolve in planning:** bundled pictures are same-origin paths (for example `/media/clothing/hero.svg`), but the existing safe-image rule (`safeImageSrc` in `src/lib/storeContent.ts`) accepts http and https addresses only, and the server refuses anything else. The rule must be widened narrowly to allow exactly the bundled media folder (and nothing else relative), with tests that a path outside it, a protocol-relative address and a path with `..` are still refused. The same applies to the product API's `imageUrl`.
- Where a picture sits behind text, the text keeps contrast through `readableTextOn` or a plain background strip, never by assuming the art is light or dark.
- A credits note is not needed (original work), but the folder holds a short README saying so.
- Picture size is kept small (target under about 15 KB each) and the PWA offline cache is not grown by them.

## Sample products (decided: checkbox)

- Each template defines about 8 sample products (name, short description, price, the bundled picture, a modest inventory). Names start with "Sample: " and the description says it is a sample.
- Applied only when the checkbox is ticked and the store currently has no products. Created through the existing products API, one record each, after the layout is applied.
- If creating products fails, the template is still applied and the owner is told clearly (a toast), without partial silent failure. Created products are not rolled back. **My call:** best-effort creation, reported plainly.
- Prices use the store's default asset the way manual products do today; the builder reads how the product form chooses the asset code and follows it.
- The product row blocks in a template use "all products", so they fill from whatever the store has, samples or the owner's own.

- **Removing samples (decided):** samples are saved as live products as soon as the template is applied, even if the owner then discards the unsaved layout. So the Products section shows a "Remove sample products" button while any product whose name starts with "Sample: " exists. It asks first, deletes only those products, and reports how many were removed. The "Sample: " name prefix is the whole marking mechanism (no schema change).

## Calls the writer made (for you to check)

- Applying a template over content replaces the theme and all pages wholesale, as the Marketplace template does today, and still asks first. The sample-products checkbox shows whenever the store has no products, even if it has other content.
- The rebuilt Marketplace keeps its Deals page and structure; existing browser tests that use it stay valid. The other templates use Home, Shop, About and Contact.
- The shared safe-image rule is widened only for the bundled media folder. The products API is not changed (it does not validate image addresses today; hardening it is separate work). Draft save and publish validation use the widened rule.
- Bundled paths are same-origin, so they also work on custom-domain and public store pages served by the same app.
- Each template has one palette. "Light and dark" in the accessibility scans means the browser colour-scheme setting, as the existing scans do; no second palette per template.
- Thumbnails count toward the per-picture size budget. The service worker's existing runtime caching of viewed SVGs is accepted as "not growing the offline cache" (nothing is precached).
- Sample product prices use the asset code the product form defaults to (XLM today), with a modest inventory.

## Constraints

- Strict TypeScript, no `any`; Tailwind literals; shadcn primitives; owner text rendered only as React text; existing block validation applies to every template's blocks (a template's draft must pass `validateContent`; a unit test builds every template and validates it).
- No database schema change. Testnet is irrelevant here (no blockchain code).
- Existing stores are not changed. Existing tests are updated only where the template count or names honestly change.
- Docs never name any outside website or product. Screenshots are never committed.
- Every user-visible change has a browser test; `npm run test:ui` passes before every commit.

## Tests expected (the builder fills in details)

- Unit: every template builds, has fresh ids on each build, validates, uses only existing block types, links resolve to pages that exist; every bundled picture a template references exists on disk; widened image rule accepts only the media folder.
- Browser: for each template, apply it on an empty store, publish, open the public page; no horizontal scroll at 375 and 1280 px; accessibility scan in light and dark; chips filter the grid and announce the count; the sample-products checkbox adds samples (and not when unticked, and not shown when products exist); applying over content asks first.

## Left to the builder

Exact copy, colours and fonts per template (within contrast rules), exact block spans and ordering, how the thumbnails are drawn and stored, the exact shape of the media folder, how the category chips are implemented, and the task breakdown. Branches: the picker and the Marketplace rebuild first, then media and the four new templates, then sample products.
