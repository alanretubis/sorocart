# SoroCart

**Open an online shop without code, get paid on Stellar, and have the money reach a bank.**

### The problem

Many small sellers take orders through chat apps. A proper online shop costs money to build and run, and card and payment services take a cut of every sale. Without one, the buyer has to pay first and hope the goods arrive, and the seller ends up with stablecoins they can't easily spend at home.

### How SoroCart solves it

- **A shop without code, free to start:** pick a template, add products and publish. The Free plan costs nothing.
- **Low fees:** shoppers pay in USDC or XLM on Stellar, where a payment costs a fraction of a cent in network fees.
- **Buyer protection:** a payment can wait in a smart contract until the shopper confirms delivery, and is refunded if the order is cancelled. The contract service keeps 0.3%.
- **Money that reaches a bank:** the seller can cash out USDC to a local bank QR code.

```
Build a shop  →  Shopper pays in USDC  →  Money is held  →  Shopper accepts delivery  →  Store is paid  →  Cash out to a bank
```

**Try it:** [staging-sorocart.vercel.app](https://staging-sorocart.vercel.app) has the newest features, including held payments and cashing out · [Plans and pricing](https://staging-sorocart.vercel.app/pricing)

**Live site:** [sorocart.vercel.app](https://sorocart.vercel.app), updated after features are tried on staging · [Health check](https://sorocart.vercel.app/api/health)

Everything runs on Stellar **Testnet**: XLM and USDC here have no real value, and bank payouts are simulated. New features reach `develop` before the live site.

## ⭐ Built on Stellar

| Tool | What SoroCart does with it |
|---|---|
| **Stellar SDK and Horizon** | Takes XLM and USDC payments and matches each one to its order by receiver, amount, issuer and memo |
| **[Trustless Work](https://docs.trustlesswork.com)** (Soroban escrow) | Holds a payment in its own contract until the shopper accepts delivery, or refunds it |
| **[Reflector](https://reflector.network/docs)** (Soroban price oracle) | Shows what an XLM or USDC price is worth in familiar money |
| **[Fystack](https://docs.fystack.io)** | Makes a wallet for owners who have none, with balances and withdrawals |
| **[Gaian](https://developer.gaian.network/v2/introduction)** | Pays a local bank QR code from the store's USDC |
| **Varial, Hana, xBull** | Sign-in by approving a message in the wallet, and payment from any of them or by a link or QR code |

**[How SoroCart uses Stellar](docs/stellar.md)** explains each step and links to real Testnet transactions.

## 🌟 Key Features
- **Visual Store Builder:** Drag-and-drop canvas to create professional storefronts without code.
- **Stellar checkout:** Pay in Testnet XLM or USDC from a wallet or a QR code. The order records verified payments and refunds.
- **Buyer protection:** A store can have USDC payments held until the shopper accepts delivery. Shoppers can report a problem, and an admin decides if the two cannot agree.
- **Wallet included:** Owners without a Stellar wallet can have one made for them.
- **Cash out:** Turn USDC into a payment to a local bank QR code.
- **Approximate prices:** Shoppers see roughly what an XLM or USDC price is worth in dollars or their own currency.
- **Plans:** Free, Standard and Premium accounts with limits on stores, products, monthly orders and file storage. See the [plan matrix](docs/plan-matrix.md).
- **Store and platform management:** Manage products, orders, optional merchant subscriptions, and statements.
- **Owner data:** Download everything in an account, or delete the account.
- **PWA:** Install the app on supported browsers, and browse saved storefronts offline.

Planned work includes loyalty points, store subdomains and custom domains. See the [roadmap](docs/roadmap.md).

## 🛠 Tech Stack
- **Frontend:** Next.js, TypeScript, Zustand, `dnd-kit`, Tailwind CSS, Shadcn UI.
- **Blockchain:** Stellar SDK, Horizon and Soroban RPC. See [Built on Stellar](#-built-on-stellar).
- **Backend:** PostgreSQL, Prisma ORM, and server-managed sessions for owners (Google, emailed code or wallet) and shoppers.
- **Infrastructure:** Docker & Docker Compose, Vercel, Prisma Postgres, Cloudflare R2 (picture uploads).

## 👥 Who uses it

| Role | What they do | Sign-in |
|---|---|---|
| Platform admin | Plans and billing settings, suspending accounts, audit log at `/admin` | Google, in a browser confirmed by an emailed code |
| Store owner (tenant) | Builds stores, sells, and manages orders, refunds and the plan | Google, emailed code or Stellar wallet |
| Shopper (tenant user) | Buys from one store and follows their orders there | That store's Google or emailed-code sign-in |

Each owner only reaches their own stores, and a shopper's account belongs to a single store. [Roles in detail](docs/plan-matrix.md#roles)

## 🧪 Demo accounts

There is one owner account per plan. Each signs in with its own Testnet wallet:

| Plan | Wallet address |
|---|---|
| Free | `GB4MF3ELL3I65BIQVZGYFSHFAWML6SNKIQL3EYHCOPV2CJSJYRVHAVZC` |
| Standard | `GCNSXZIOV2GZYAQDC3TBLD3XFC567ZSK5UCF6QTZVDPGBWTFGIHD2WTT` |
| Premium | `GBXS4OA5J44BQVJ3HRFT3MMP5AQOXOKUVRO5344QJESFUPBQUF5DNGDK` |

Reviewers receive the site address and the secret keys separately. The keys are never kept in this repository. To sign in:

1. Install [Varial](https://www.varialwallet.com/) and switch it to **Testnet**.
2. Import the secret key of the plan you want to see.
3. Sign in to SoroCart with **Connect a wallet** and approve the request in Varial.

To see the shopper's side, open a demo store and sign in there with Google. Use these wallets for the demo only: anyone with a secret key controls that wallet.

## 🚀 Getting Started (Local Development)

### Prerequisites
- [Docker](https://www.docker.com/) & Docker Compose
- A supported Stellar wallet for publishing a store and for checkout, such as [Varial](https://www.varialwallet.com/) (formerly Freighter)

### Installation
1. **Clone the repository.**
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

## 🖼 Picture uploads (Cloudflare R2)

Uploads are hidden until an R2 bucket is connected with five settings: `R2_ACCOUNT_ID`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`, `R2_BUCKET` and `R2_PUBLIC_URL`. The steps, including the CORS rule, are in [picture uploads](docs/uploads.md#setup).

## 🌍 Environments

| | Branch | Address | Database |
|---|---|---|---|
| Production | `main` | [sorocart.vercel.app](https://sorocart.vercel.app) | Production |
| Staging | `develop` | [staging-sorocart.vercel.app](https://staging-sorocart.vercel.app) | Its own |

Changes go to `develop` by pull request and are tried on staging before a release to `main`. A release that adds database tables updates the database first: see [deployment](docs/deployment.md).

## 📖 Documentation
Detailed blueprints are available in the `/docs` folder:
- [Concept](./docs/concept.md) - The vision and value proposition.
- [Tech Stack](./docs/tech-stack.md) - Architecture and tooling.
- [Plan matrix and roles](./docs/plan-matrix.md) - What each plan includes, and who can do what.
- [Operations](./docs/operations.md) - Health check, logs, rate limits and the production image.
- [Deployment](./docs/deployment.md) - Local and production workflows.
- [How SoroCart uses Stellar](./docs/stellar.md) - Each step, the tools behind it, and transactions to check.
- [Soroban contracts](./docs/soroban-logic.md) - The contracts in use and what is planned.
- [Infrastructure](./docs/infrastructure.md) - Domain and PWA strategy.
- [Git Strategy](./docs/git-strategy.md) - Branching, roadmap status and merge criteria.
- [Roadmap](./docs/roadmap.md) - Full scope of each phase.
- [Held payments](./docs/held-payments.md) - Payments held until the shopper accepts delivery.
- [Managed wallets](./docs/managed-wallets.md) - Wallets SoroCart creates for owners.
- [Cashing out](./docs/cash-out.md) - Turning USDC into a bank payout, on a test service.
- [Testing](./docs/testing.md) - Test rules and commands.

## ⚖️ License
SoroCart is released under the [MIT License](LICENSE). You may use, change and share it, as long as the copyright and license notice stay with it. It comes without a warranty.

Copyright © 2026 Alan Teves Retubis
