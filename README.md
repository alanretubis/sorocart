# SoroCart - PWA Drag-and-Drop Online Store Creator 🚀

SoroCart lets merchants build and publish their own online stores with a drag-and-drop editor. Shoppers can pay merchants directly in XLM or USDC on Stellar Testnet. SoroCart uses Horizon to verify each payment against the order.

## 🌟 Key Features
- **Visual Store Builder:** Drag-and-drop canvas to create professional storefronts without code.
- **Stellar checkout:** Pay in Testnet XLM or configured Testnet USDC. The order records verified payments and independently sent refunds.
- **Store and platform management:** Manage products, orders, optional merchant subscriptions, and statements.
- **PWA:** Install the app on supported browsers.

Planned work includes Soroban escrow and loyalty, store subdomains, and custom domain mapping. See the [roadmap](docs/roadmap.md).

## 🛠 Tech Stack
- **Frontend:** Next.js, TypeScript, Zustand, `dnd-kit`, Tailwind CSS, Shadcn UI.
- **Blockchain:** Stellar SDK and Horizon, with Varial (formerly Freighter), Hana, and xBull wallet choices.
- **Backend:** PostgreSQL, Prisma ORM, and server-managed sessions for owners (Google, emailed code or wallet) and shoppers.
- **Infrastructure:** Docker & Docker Compose, Vercel, AWS S3/Cloudinary.

## 🚀 Getting Started (Local Development)

### Prerequisites
- [Docker](https://www.docker.com/) & Docker Compose
- A supported Stellar wallet for publishing a store and for checkout, such as [Varial](https://www.varialwallet.com/) (formerly Freighter)

### Installation
1. **Clone the repository** with a GitHub account that has access.
   ```bash
   git clone --branch develop https://github.com/alanretubis/sorocart.git
   cd sorocart
   ```

2. **Environment setup**
   Copy the Testnet defaults. Set `NEXTAUTH_URL` to the exact URL you will use in the browser. The default is `http://localhost:3000`. To exercise shopper checkout, configure [Google or email sign-in](docs/shopper-authentication.md). Owners can sign in with Google, an emailed code or a wallet, using the same settings ([wallet authentication](docs/wallet-authentication.md)).
   ```bash
   cp .env.example .env
   ```

3. **Launch with Docker**
   ```bash
   docker compose up --build -d
   ```

4. **Access the app**
   Open [http://localhost:3000](http://localhost:3000) in your browser.

The default setup is for a fresh checkout with ports 3000 and 5432 free. On the owner's machine, use the established [local Docker stack](docs/testing.md#owners-local-docker-stack-sorocart-local). For wallet funding, trustlines, and the checkout demo, see [Testnet checkout](docs/testnet-checkout.md).

## 📖 Documentation
Detailed blueprints are available in the `/docs` folder:
- [Concept](./docs/concept.md) - The vision and value proposition.
- [Tech Stack](./docs/tech-stack.md) - Architecture and tooling.
- [Deployment](./docs/deployment.md) - Local and production workflows.
- [Soroban Logic](./docs/soroban-logic.md) - Smart contract design.
- [Infrastructure](./docs/infrastructure.md) - Domain and PWA strategy.
- [Git Strategy](./docs/git-strategy.md) - Branching, roadmap status and merge criteria.
- [Roadmap](./docs/roadmap.md) - Full scope of each phase.
- [Held payments](./docs/held-payments.md) - Payments held until the shopper accepts delivery.
- [Managed wallets](./docs/managed-wallets.md) - Wallets SoroCart creates for owners.
- [Cashing out](./docs/cash-out.md) - Turning USDC into a bank payout, on a test service.
- [Testing](./docs/testing.md) - Test rules and commands.

## ⚖️ License
Distributed under the MIT License. See `LICENSE` for more information.

## Agent orchestration

See [Orca development and QA workflow](docs/agent-workflow.md) for the Conductor, Claude/Forge and Codex/Sentinel setup.
