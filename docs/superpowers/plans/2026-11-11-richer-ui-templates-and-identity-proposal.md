# Richer UI, Templates and Store Identity: Proposal

> **Image/Hero picker update:** The limited inline starter-image picker in [the implementation plan](2026-11-12-starter-image-picker.md) is implemented and its required UI checks pass; it is ready for independent Sentinel QA. This does not approve uploads, other picker integrations, automatic new-block images, rich UI polish or store identity. The historical proposal wording below records the original scope.

> **Status:** The template and starter-media parts are built by `feature/store-type-templates` (decision 1 was settled as bundled original art, drawn in code); the limited Image/Hero picker is implemented, while uploads, other picker integrations, rich UI polish and store identity remain open.
>
> **Original status:** Proposal for approval. Nothing here is built. Once approved, each branch below gets a design and a task-level implementation plan in the same format as the earlier plans.

**Goal:** Make stores look finished and feel alive out of the box: a richer visual finish (depth and motion), ready-made starting points for common kinds of store with real imagery, and a proper store identity (name, logo and the rest) that shows up everywhere a shopper meets the store.

## What exists today

| Area | Today | Gap |
|---|---|---|
| Visual finish | Flat white cards with a thin border, one subtle shadow on a few blocks, a colour change on link hover | No elevation scale, no hover lift, no press or focus feedback beyond the browser default, no scroll reveal, no image zoom |
| Templates | Two: Marketplace and Blank | No starting points for specific kinds of store; the picker is a short list without previews |
| Media | Image blocks take an address; product images are addresses; templates ship no images | A new store from a template has grey boxes where pictures should be; owners must find and host images themselves |
| Store identity | A navigation "brand" text and the theme colours and font | No logo, tagline, favicon or share image; the browser tab and the manifest do not carry the store's own name |

## The four branches, in order

### 1. `feature/rich-ui-polish`
- **Tokens first.** One small set of design tokens used by the storefront and the builder: an elevation scale (for example flat, raised, floating), a motion scale (durations and easing) and focus and press states. Components use the tokens, never one-off values.
- **Effects.** Hover lift and soft shadow on product cards, promo cards and feature items; a pressed state on buttons; image zoom on product cards; a soft fade and rise as blocks scroll into view. Navigation links and buttons get clear hover and keyboard-focus states.
- **Owner control.** An "Effects" choice in Store Theme: None, Subtle (default) and Lively. It is stored with the theme and applies to the published store.
- **Constraints.** Every effect is disabled under `prefers-reduced-motion`; animations only move or fade (no layout shifts); text keeps 4.5:1 contrast in every state; effects must not slow scrolling on a phone (transform and opacity only).

### 2. `feature/store-identity`
- **Fields.** Store name (display name), logo, tagline, favicon and a share image. All optional; the store falls back to what it shows today.
- **Where it shows.** The header navigation (logo beside or instead of the brand text), the page title and metadata of the published store (`/store/{key}`), the share preview, and the web app manifest name and icon for an installed store.
- **Storage.** New optional fields on `Store`; existing stores are unaffected and need a one-time `prisma db push` (and a rebuilt app container so the client regenerates).
- **Images.** Logo, favicon and share image are image addresses at first (same safety rules as the Image block); uploads follow once file storage exists (see decisions).
- **Builder.** A "Store identity" section among the store-level sections, with a live preview of the header.

### 3. `feature/media-library`
- **Starter set.** A bundled set of placeholder photographs, illustrations, icons and textures grouped by theme (people, products, interiors, food, abstract and so on), small and optimised, stored in the repository's `public/` folder so they work offline and cost nothing to serve.
- **Picker.** An image picker in the builder used by the Image block, the hero and promo cards, the gallery, the logo and product images: choose from the starter set, paste an address, or (later) upload.
- **Defaults.** New blocks and every template use starter images instead of empty boxes.
- **Constraints.** Every bundled image has a licence that allows free use in products, recorded in a credits file; images are served in modern formats at a few sizes; the PWA offline cache stays minimal (no large binaries in IndexedDB, as `AGENTS.md` requires).

### 4. `feature/store-type-templates`
- **Templates.** Starting points for specific kinds of store, for example fashion, electronics, food and grocery, home and living, beauty, and digital goods or art. Each is a complete, editable store: theme (colours and font), pages (Home, Shop, About, Contact), navigation, blocks arranged for that kind of business, written placeholder copy and starter images from the media library.
- **Sample products.** An optional "Add sample products" action per template that creates a few clearly marked demo products with images, which the owner can delete.
- **Picker.** The template picker gains categories, a short description and a preview image for each, and keeps "Blank".
- **Quality bar.** Each template is checked in the browser tests: it applies, publishes, passes the accessibility scans in light and dark and renders without horizontal scroll on a phone.

## Decisions needed

1. **Source of default images.** Bundle a curated set of licensed free images in the repository (works offline, simple, adds weight to the repository and the build), or reference an external image service by address (lighter, but depends on a third party and the network). Recommendation: bundle a small curated set.
2. **Uploads.** Logos and photos are addresses today. File storage is listed in the tech stack (`docs/tech-stack.md`: S3 or Cloudinary) and the environment template already has Cloudinary placeholders, but nothing is built. Decide whether uploads belong in this phase (a fifth branch) or stay a later phase.
3. **Effects default.** Ship with Subtle as the default for new stores, and what existing stores get (recommendation: Subtle, applied on the next publish).
4. **Store types.** Confirm the first set of kinds of store (the list above is a starting guess) and how many templates to ship first.
5. **Identity fields.** Confirm the field list (name, logo, tagline, favicon, share image) and whether a store may show a logo and the brand text together.

## Out of scope

Image uploads (unless decision 2 says otherwise), a template marketplace or user-submitted templates, an image editor or cropper, video, and changes to checkout or payments.

## Risks

Image weight and licensing are the main risks: every bundled file adds to the repository and must be credited. Motion can hurt accessibility and performance if it is not gated and limited to transform and opacity. Templates multiply the number of layouts the browser tests must cover, so each one needs a small shared test harness rather than a hand-written spec.
