# Landing Page and Wallet Navigation: Design

> **Status:** Approved by the project owner in conversation (they asked for the plan after one round of questions). Nothing here is built yet.
> **Roadmap:** `docs/git-strategy.md`, Phase 14 `feature/landing-wallet-nav`.

## Intent

Today a first-time visitor sees a small header, a big "SoroCart" title, one sentence and a single "Connect Freighter Wallet" button in the page body, plus a faint italic hint. It does not show what the platform offers, and the wallet control is not part of any navigation. The owner wants visitors to see the solution and the convenience the platform offers, in a page that is attractive and easy to use, and wants the connect-wallet control moved into a navigation.

## Goals

- A site header on the builder page with the brand, a few in-page links (shown only to visitors who have not connected), the dark-mode toggle and the wallet control. The wallet control is a "Connect wallet" button when disconnected and, when connected, a compact chip with the shortened address that opens a small menu with "Copy address" and "Disconnect".
- A landing page for visitors who have not connected: a hero with a one-sentence promise and a clear "Connect wallet" call to action, a "How it works" section (three steps), a features section, a showcase of the ready-made store templates (Retail, Clothing, Cosmetics, Sports, Marketplace), help for people without the wallet extension, and a closing call to action.
- The connected experience (the builder) is unchanged apart from losing the old in-body title, "Connected:" chip and connect button, which the header now provides.
- Accessible and responsive: landmarks, a skip link, keyboard-operable menu, contrast in light and dark, no sideways scroll at 375 px.

## Non-goals

- Supporting wallets other than Freighter, changing how a wallet connects, or changing the stored session.
- A marketing site with several pages, pricing, sign-up forms or analytics.
- Changing public store pages (`/store/...`) or their headers.
- Rich-UI effects beyond what the landing needs (the shared shadow and animation work is `feature/rich-ui-polish`).

## Anti-goals

- A flash of the landing page for someone who is already connected (the stored session loads after the first render today). The page must show neither the landing nor the builder until the stored session has been read.
- Copy that promises things the product does not do (prices, speed guarantees, fees, uptime) or names any outside website or product other than the wallet and the network the app already integrates.
- A sticky header that overlaps the builder's own sticky panes at wide widths.

## Decisions (writer's calls, for the owner to check)

- The header is static (not sticky), so it cannot cover the builder's sticky library and settings panes.
- One wallet hook instance in the page owns the connect state; the header and the landing call to action share it, so an error or a loading state shows in both.
- The in-page links are "How it works", "Templates" and "Features", plain anchors to section ids; they are hidden once connected.
- The template showcase uses the bundled starter thumbnails (`STARTER_MEDIA[id].thumb`) as decorative images and the names and descriptions from `STORE_TEMPLATES`, so it never drifts from the real collection.
- The help for people without the extension links to the wallet's own install page (`https://www.freighter.app/`) and says plainly that a wallet extension is needed; it does not claim anything about the wallet beyond that.
- Copy tone: plain and descriptive. No claims about fees, speed or availability.

## Constraints

Strict TypeScript, no `any`; Tailwind literals; shadcn primitives where they exist; heroicons or lucide icons (both already used). Every user-visible change has a browser test; `npm run test:ui` passes before every commit; screenshots are never committed. Docs never name any outside website or product except as above.
