# Wide Builder Layout and More Store Components: Design

> **Status:** Draft for approval. Nothing here is built. Once approved, each of the four parts below gets its own task-level implementation plan in `docs/superpowers/plans/`, in the order given.

## Why

Two things hold the builder back for people making a store:

1. **The builder wastes the screen.** On a wide monitor the builder is capped at about 1150 px and centred, so large empty margins sit on both sides while the owner scrolls a narrow canvas. Block settings open inline under the block, which pushes the rest of the page down and makes the canvas jump.
2. **There is little to build with.** The palette offers five blocks: Hero, Product grid, Text, Contact form and Image. A shop that looks like a real shop needs promotions, reassurance (delivery, returns), proof (testimonials, FAQ), a footer and a way to collect emails.

**Success looks like:** an owner on a 1920×1080 monitor sees the library, the canvas and the settings at once with no wasted margins; can find a component by typing a few letters; can build a convincing store from a larger set of components; and every store made before this change looks and works exactly as before.

## Goals

- The builder fills the browser width. On wide screens it shows three panes: a component **library** on the left, the **canvas** in the middle, a **settings** panel on the right.
- The library is searchable and grouped by purpose, so a long list stays easy to scan. Dragging an item onto the canvas, or its Add button (the keyboard way), both still work.
- Selecting a block opens its settings in the right panel instead of inline under the block. With nothing selected, the right panel shows the store-level sections that live in the left sidebar today: Publish, Pages, Navigation, Dashboard, Store Theme and Manage Products.
- Twelve new components, listed below, each addable, editable, saved, published and shown on the live store.
- Everything stays usable by keyboard and screen reader, and passes the existing accessibility scans.

## Non-goals

- A store-wide footer or a store-wide notice bar above the header. Both need data stored at the store level; they are blocks you place on a page for now.
- Image uploads. Images are addresses (http/https), as with the Image block today.
- Video embedding and other third-party embeds.
- Shopper accounts, a cart and checkout, ratings and reviews, product categories and variants. These belong to other phases.
- Changing the storefront's look or the theme system.

## Anti-goals

A result that technically works but is a failure:

- A store made before this change renders differently, or fails to load, or fails to save.
- Editing gets slower or fiddlier: more clicks to reach a block's settings, or settings that disappear when the owner clicks elsewhere by accident.
- The wide layout needs a mouse. Every pane, the search, Add buttons, block selection and the settings must work from the keyboard.
- A phone or narrow window gets three cramped columns.

## Constraints

- Existing stack and rules apply (`AGENTS.md`): strict TypeScript, no `any`, Tailwind utility classes, shadcn components, conventional commits, every user-visible change has a browser test, screenshots are never committed.
- Owner text is only ever rendered as text, never as HTML. Every link goes through the existing link checks (`resolveLink`, `safeHref`); every image address through `safeImageSrc` at validation and again at render.
- Block and item limits are enforced on the server in `validateContent`, the same way existing limits are.
- Existing block JSON must keep loading. New block types are additive; no existing block's stored shape changes.
- Only the newsletter part (part 4) changes the database. It adds one table and needs a one-time `prisma db push` on existing databases. Parts 1 to 3 change no schema.
- The pre-commit UI check (`npm run test:ui`) must pass for each commit.

## The four parts, in order

Each part is independently shippable and gets its own plan.

### Part 1: The wide builder layout

- On wide screens (from the `xl` breakpoint, 1280 px) the builder container is as wide as the window with a small gutter, and shows three panes. Below `xl` it keeps today's two-pane arrangement (sidebar and canvas), and below `lg` everything stacks, as now.
- **Left pane: the library.** A search field at the top filters the list as the owner types (matching the component's name and a few keywords). Components are grouped under headings: Banners and promos, Products, Content, Media, Forms, Page. Each item shows its name, a one-line description and a small icon, with the drag grip and an Add button (the keyboard way in). The existing block limit message stays.
- **Right pane: the settings.** Selecting a block (clicking it, or its Edit button) shows that block's Content and Layout tabs here, and the selected block is clearly marked on the canvas. Selecting another block switches the panel. Clicking empty canvas, or a Close button in the panel, clears the selection. With nothing selected the panel shows the store-level sections (Publish, Pages, Navigation, Dashboard, Store Theme, Manage Products), grouped so they are not one long scroll.
- Both side panels can be collapsed with a toggle that leaves only an icon, and the choice is remembered per browser (the left toggle replaces today's sidebar toggle and keeps its storage key behaviour: open by default).
- The canvas remains the single drag-and-drop area for both reordering and dropping from the library.
- Today's inline settings panel under a block goes away. Anything that depends on it (tests, the keyboard flow that moves focus into the panel) moves with it.

### Part 2: Display blocks that need no new data

Eight blocks, each with the content below. Where a block holds a list, the settings panel edits it with add, remove and reorder controls (the same pattern the navigation editor uses). Exact limits are the builder's to set, within the ranges given.

| Block | Content the owner edits | Notes |
|---|---|---|
| **Button** (call to action) | label, link (page or address), style (solid or outline), size, alignment | Shown only when it has a label and a safe link, like the hero button. |
| **Divider / spacer** | kind (line or blank space), height (small, medium, large) | A decorative line must not be announced to screen readers. |
| **Feature strip** | up to 6 items: icon, title, short text | Icon chosen from a fixed set of about 8 (delivery, returns, secure payment, support, gift, leaf, star, tag). Items sit in a row and wrap on narrow screens. |
| **FAQ** | up to 12 questions with answers | Collapsible answers that work without JavaScript and by keyboard. |
| **Testimonials** | up to 6 quotes: quote, name, place or role | Text only (no photos) for now. |
| **Notice banner** | one line of text, optional link, tone (information, promotion, alert) | The owner can let visitors dismiss it; a dismissal lasts for that visit only. Tones use fixed, accessible colour pairs, not free colours. |
| **Image gallery** | 2 to 12 images: address, alt text; columns (2 to 4) | Same image rules as the Image block, including the fallback when an image fails to load. |
| **Footer** | up to 4 link columns (heading and up to 6 links each), a copyright line, a back-to-top link on or off | A block placed on a page, not store-wide. The existing small "Powered by SoroCart" line stays beneath it. |

### Part 3: Promo card rail and product row

- **Promo card rail.** Up to 8 tall cards (about 2:3), each with a heading, an optional sub-line, an image address, an optional fine-print line, a background colour and a link. About five show at once on desktop; the rail scrolls sideways with next and previous buttons, by swipe and by keyboard, and every card's link is reachable by keyboard. Stacks or scrolls sensibly on a phone.
- **Product row** (also covers "featured products"). A heading, a source, a limit and an optional "See all" link to the product results page. The source is either *all products* or *picked products*, where the owner ticks which products to show in the settings panel. Picked products are stored by id; an id whose product no longer exists is skipped, never an error. The row scrolls sideways and uses the existing product card.
- Neither block changes the database.

### Part 4: Newsletter sign-up

- **Block:** heading, intro, button label, and the message shown after signing up.
- **Visitors:** enter an email and submit. The form checks the format (and length up to 254 characters) before sending, and shows a clear error or the success message. Signing up twice with the same email on the same store counts once and still shows the success message.
- **Storage:** a new `NewsletterSubscription` table linked to a store, holding the email and the time, with the pair (store, email) unique. Existing databases need a one-time `prisma db push`.
- **Owner:** the Dashboard shows the number of subscribers next to the contact-message count. Viewing or exporting the list is out of scope for this part.
- The public sign-up endpoint is open to any visitor, like the contact form endpoint. It must validate input, reject oversized or malformed requests, and never reveal whether an email was already subscribed.

## Decisions the owner made

- Direction: use the full width, with a component library on the left and a settings panel on the right.
- The twelve components above, as a first batch.
- Footer and notice banner are blocks on a page, not store-wide, for now.
- "Featured products" is a hand-picked product row, not a new product field.
- Gallery and promo cards use image addresses.
- A new database table for newsletter sign-ups is acceptable.
- Order of work: layout, display blocks, promo rail and product row, newsletter.

## Left to the builder

- Exact file and component structure, names, and how selection state is shared between the canvas and the settings panel.
- The icon set, spacing, colours of the notice tones, and exact limits within the ranges above.
- Whether the library groups start expanded or collapsed (default: expanded) and how search keywords are matched.
- The template: whether the Marketplace template should use any of the new blocks (default: leave it as is in parts 1 to 3).
- Test structure, as long as every new block has unit tests for its renderer and validation, and a browser test for adding, editing, publishing and viewing it.

## Order of work and risks

1. Part 1 first, so the new components land in the better library.
2. Parts 2 and 3 add blocks in groups; each block follows the same path: type and limits, validation, renderer, settings, library entry, tests. A shared item-list editor (add, remove, reorder) is the main reusable piece and is worth building once.
3. Part 4 last because it is the only schema change.

Known risks: the settings move changes a flow existing browser tests depend on; the number of block types grows the settings code, which is already one large file; and the public newsletter endpoint is a new place where untrusted input arrives.
