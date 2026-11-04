# Marketplace Components: Gap Review and Recommendation

> **Status:** Proposal for approval. Nothing here is built. Once approved, each branch below gets a task-level implementation plan in the same format as the earlier plans.

**Goal:** Make the default Marketplace template read as a full online marketplace storefront (search-first header, department strip, banner carousel, promo cards, product rows, deal badges, rich footer) by adding the components and product data it needs.

**How this was reviewed:** The block set, product model, navigation and the Marketplace template were compared against the standard structure of large marketplace home pages: a header with a department-scoped search bar, a secondary department strip, a rotating hero banner, grids of promotional cards that show a heading, a "see more" link and a 2×2 set of image tiles, horizontally scrolling product rows, product cards with price emphasis and deal badges, and a multi-column footer. Only layout patterns are reused. No logos, artwork, copy or brand colours are copied, and the template keeps its own wording and palette.

## What we have today

| Area | Today | Limit for a marketplace look |
|---|---|---|
| Blocks | Hero, Text, Product grid, Contact form | Four blocks; no image, carousel, card or footer blocks |
| Navigation | Navbar or sidebar: brand plus a flat list of links | No search box, no department strip, no cart or account slots, no dropdown groups |
| Hero | One banner on the theme colour, title, subtitle, one button | No background image, no multiple slides |
| Product grid | 2–5 columns, name filter box, heading | No sorting, no category/featured/newest source, no horizontal row mode, no "see more" link |
| Product card | Image, name, description, price, low-stock badge | No old/deal price, no discount badge, no rating, no delivery line, name and image sizes fixed |
| Product data | name, description, price, asset, imageUrl, inventory, low-stock threshold | No category, no featured flag, no compare-at price |
| Images | A product has an `imageUrl`; nothing else can show an image | No image block, no hero background, no promo tiles; no upload, so URLs only |
| Footer | One fixed "Powered by" line | No owner footer, link columns or copyright |
| Pages | Several pages with a navbar | No category listing page with filters |

## Missing components, in priority order

**Tier 1: needed to get the marketplace look**

1. **Image support (by address).** An optional image address on the hero (background) and a standalone Image block. Validated like links (http/https only), rendered with alt text and a fixed aspect ratio. Everything below depends on it. Uploads stay out of scope: the tech stack lists file storage, but it is not built.
2. **Store header with search.** A third navigation style, `header`: brand, a search box (optionally scoped to a category), a department strip of links, and slots for a cart and account link that appear only when those features exist. Search submits to a product listing page.
3. **Product data for merchandising.** Add `category` (text), `featured` (boolean) and `compareAtPrice` (number, optional) to `Product`. Schema change via `prisma db push`, validated server-side.
4. **Product row/collection block.** Evolve the Product grid with a `source` (all, featured, newest, a category), a `limit`, a `layout` of grid or horizontally scrolling row, and a "See all" link to the listing page. This also resolves the duplicate-products problem that forced the second Home grid out of the template.
5. **Product card upgrade.** Strike-through compare-at price and a discount badge, price emphasis, a two-line title clamp, square image with fixed aspect ratio, and an optional delivery text line set by the owner on the block.
6. **Promo cards block.** A set of cards, each with a heading, a link ("Shop now"), and either one image or a 2×2 set of image tiles (each tile an image and alt text, optionally taken from chosen products). Four across on desktop, stacked on phones.
7. **Footer.** A store-level footer shared by all pages: up to 4 link columns, a copyright line, optional back-to-top link. Replaces the fixed line (the "Powered by" credit stays as a small last line).
8. **Hero carousel.** The Hero gains up to 5 slides with previous/next controls and dots. Autoplay is off by default and respects reduced-motion; every slide is reachable by keyboard.

**Tier 2: completes the experience**

9. **Product listing page** at `/store/{key}/products` (and category filters via query): sidebar filters (category, price range, in stock), sorting (price, newest), result count. Needs Tier 1 items 2–4.
10. **Announcement bar**: one dismissible promotional strip above the header.
11. **Feature strip block**: icon, title and text items (delivery, returns, secure payment), replacing the three plain text blocks the template uses today.
12. **Button/CTA block** and **Spacer/Divider block** for composing sections.
13. **Newsletter sign-up block** (stores the email like contact submissions).

**Tier 3: depends on other phases**

14. **Ratings** on cards (needs Phase 7 reviews). **Cart and account slots** in the header (needs Phase 8 cart). **Variants** on cards (Phase 7).

## Recommended phase and branches

**Phase 12: Marketplace Components** (proposed). Order matters because later branches consume earlier ones.

1. `feature/image-support`: image addresses, Image block, hero background image. No schema change.
2. `feature/product-merchandising`: `category`, `featured`, `compareAtPrice` on `Product`; Product Manager fields; card upgrade (deal badge, strike-through price); product grid `source`, `limit` and sort. Schema change.
3. `feature/store-header`: `header` navigation style with search, department strip, announcement bar; product listing page with filters and sort.
4. `feature/promo-cards`: Promo cards block, Feature strip block, Product row layout with "See all" link.
5. `feature/footer-and-carousel`: store-level footer; hero carousel.
6. `feature/marketplace-template-v2`: rebuild the default template from the new components (below).

Each branch follows the existing workflow: a plan, subagent-driven tasks with reviews, a PR, then the next branch after merge.

## Proposed default template (v2)

1. Announcement bar (one line).
2. Header: brand, department-scoped search, department strip (Deals, Best sellers, New, categories, Contact).
3. Hero carousel (three slides) with a short overlapping row of promo cards beneath it.
4. Four promo cards across, each with a heading, 2×2 image tiles and a "Shop now" link.
5. "Best sellers" product row (scrolling), then "Today's deals" row with discount badges.
6. A four-across featured grid with the upgraded cards.
7. Feature strip (delivery, returns, secure payments on Stellar).
8. Footer with four link columns and copyright.

The template carries no products. To keep a fresh store from looking empty, add an optional **"Add sample products"** action to the starter-template flow that creates a handful of clearly marked demo products (with image addresses), which the owner can delete.

## Decisions for you

1. **Order and scope.** Is Tier 1 (eight items, six branches) the right first scope, or should the template get an interim facelift from the components we already have?
2. **Images by address only.** Accept URL-based images for now, with upload as a later feature?
3. **Product schema changes.** Accept new `Product` columns (`category`, `featured`, `compareAtPrice`) and a `db push` for existing databases?
4. **Sample products.** Include the demo-products action, or leave stores empty until the owner adds products?

## Out of scope

Shopper accounts and sign-in, cart and checkout (Phase 8), reviews and ratings (Phase 7), recommendations driven by browsing history, advertising slots, video cards, and free-form positioning.
