# SoroCart - PWA Drag-and-Drop Online Store Creator 🚀

SoroCart is a decentralized, no-code e-commerce platform that empowers creators to build, design, and deploy their own online stores using a visual drag-and-drop interface. By leveraging the **Stellar Blockchain Network**, SoroCart removes the need for traditional payment processors, offering trustless payments, on-chain escrow, and self-sovereign store ownership.

## 🌟 Key Features
- **Visual Store Builder:** Drag-and-drop canvas to create professional storefronts without code.
- **Decentralized Payments:** Native integration with Stellar for XLM, USDC, and custom assets.
- **Trustless Commerce:** Soroban smart contracts for automated order escrow and loyalty reward programs.
- **Professional Branding:** Support for subdomains (`store.sorocart.com`) and custom domain mapping.
- **PWA Experience:** Fully installable on mobile with optimized offline browsing via IndexedDB.

## 🛠 Tech Stack
- **Frontend:** Next.js, TypeScript, Zustand, `dnd-kit`, Tailwind CSS, Shadcn UI.
- **Blockchain:** Stellar SDK, Soroban (Rust), Varial (formerly Freighter) & Albedo Wallets.
- **Backend:** PostgreSQL, Prisma ORM, NextAuth.js.
- **Infrastructure:** Docker & Docker Compose, Vercel, AWS S3/Cloudinary.

## 🚀 Getting Started (Local Development)

### Prerequisites
- [Docker](https://www.docker.com/) & Docker Compose
- [Node.js](https://nodejs.org/) (v18+)
- [Varial Wallet](https://www.varialwallet.com/) (browser extension, formerly Freighter)

### Installation
1. **Clone the repository:**
   ```bash
   git clone https://github.com/your-repo/sorocart.git
   cd sorocart
   ```

2. **Environment Setup:**
   Copy the example env file and fill in your keys:
   ```bash
   cp .env.example .env
   ```

3. **Launch with Docker:**
   ```bash
   docker-compose up -d
   ```

4. **Access the App:**
   Open [http://localhost:3000](http://localhost:3000) in your browser.

## 📖 Documentation
Detailed blueprints are available in the `/docs` folder:
- [Concept](./docs/concept.md) - The vision and value proposition.
- [Tech Stack](./docs/tech-stack.md) - Architecture and tooling.
- [Deployment](./docs/deployment.md) - Local and production workflows.
- [Soroban Logic](./docs/soroban-logic.md) - Smart contract design.
- [Infrastructure](./docs/infrastructure.md) - Domain and PWA strategy.
- [Git Strategy](./docs/git-strategy.md) - Branching, roadmap status and merge criteria.
- [Roadmap](./docs/roadmap.md) - Full scope of each phase.
- [Testing](./docs/testing.md) - Test rules and commands.

## ⚖️ License
Distributed under the MIT License. See `LICENSE` for more information.

## Agent orchestration

See [Orca development and QA workflow](docs/agent-workflow.md) for the Conductor, Claude/Forge and Codex/Sentinel setup.
