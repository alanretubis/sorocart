# Tech Stack: SoroCart

## Frontend (PWA)
- **Framework:** Next.js (for robust component architecture and SEO).
- **State Management:** Zustand (to manage the complex state of the drag-and-drop editor).
- **Drag & Drop Engine:** dnd-kit (modern, lightweight, and accessible). Used for the canvas (blocks and palette drops share one context) and, through `SortableList`, for the page and navigation lists. Every drag starts from a dedicated grip. Every reorder (blocks, pages, links) also works from the keyboard through one shared hook, `useKeyboardReorder`, rather than dnd-kit's keyboard sensor: Space or Enter picks up, the arrows move earlier or later, Space or Enter drops and Escape cancels. Palette items are added from the keyboard with their Add buttons; their grips are pointer-only.
- **Styling:** Tailwind CSS + Shadcn UI (for a professional, modern look and feel).
- **UI primitives:** shadcn/ui (new-york style, Tailwind 3) lives in `src/components/ui`. The sources are copied into and owned by the repo, so edit them directly; `components.json` records the CLI settings. The storefront is themed by the store owner's runtime theme (inline style), not by the shadcn CSS variable tokens in `globals.css`, which only style the builder/admin UI.
- **PWA Capabilities:** Serwist with webpack (service-worker implementation).

## Blockchain Integration (Stellar)
- **SDK:** stellar-sdk (JavaScript).
- **Smart contracts:** Reflector's price contracts and Trustless Work's escrow, called through Soroban RPC. SoroCart has none of its own yet. See [Soroban contracts](soroban-logic.md).
- **Wallets:** Varial (formerly Freighter), Hana and xBull. Fystack keeps the key of wallets SoroCart makes for owners.
- **Bank payouts:** Gaian's sandbox.
- **Network:** Stellar Testnet only, read through Horizon and Soroban RPC.

## Backend & Infrastructure
- **Database:** PostgreSQL (via Prisma ORM) to store user profiles, store configurations (JSON layouts), and product metadata.
- **Authentication:** Server-managed sessions backed by Prisma. Owners sign in with Google, an emailed code or a wallet (SEP-53); shoppers with Google or an emailed code. `NEXTAUTH_URL` remains the configured canonical origin; NextAuth is not installed. See [wallet authentication](wallet-authentication.md).
- **File storage:** Cloudflare R2 for uploaded pictures. See [picture uploads](uploads.md).
- **API Layer:** Next.js API Routes (Serverless functions).

## Development Environment
- **Containerization:** Docker & Docker Compose (to orchestrate the App and PostgreSQL database).
- **Language:** TypeScript (across the entire stack for type safety).
