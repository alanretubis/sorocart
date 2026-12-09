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
- **Smart Contracts:** Soroban (Rust) for advanced logic (e.g., order tracking, escrow).
- **Wallet Connection:** Varial (formerly Freighter; browser extension) and Albedo.
- **Network:** Stellar Testnet (Development) -> Stellar Mainnet (Production).

## Backend & Infrastructure
- **Database:** PostgreSQL (via Prisma ORM) to store user profiles, store configurations (JSON layouts), and product metadata.
- **Authentication:** Server-managed wallet sessions backed by Prisma, using Freighter/SEP-53 proof of classic address key possession. `NEXTAUTH_URL` remains the configured canonical origin; NextAuth is not installed. See [wallet authentication](wallet-authentication.md).
- **File Storage:** AWS S3 or Cloudinary (for product images and store assets).
- **API Layer:** Next.js API Routes (Serverless functions).

## Development Environment
- **Containerization:** Docker & Docker Compose (to orchestrate the App and PostgreSQL database).
- **Language:** TypeScript (across the entire stack for type safety).
