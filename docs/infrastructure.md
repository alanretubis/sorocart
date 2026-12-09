# Infrastructure & Domain Strategy: SoroCart

## Domain Architecture
SoroCart will support a multi-tier domain strategy to provide professional branding for store owners.

### 1. Subdomain Routing
- **Pattern:** `{store-name}.sorocart.com`
- **Implementation:** 
  - **Wildcard DNS:** Configure a wildcard A/CNAME record (`*.sorocart.com`) pointing to the load balancer/proxy.
  - **Middleware Routing:** A Next.js middleware will intercept the request, extract the subdomain from the `Host` header, and fetch the corresponding store configuration from the PostgreSQL database.

### 2. Custom Domain Mapping
- **Pattern:** `www.client-store.com`
- **Implementation:**
  - **CNAME Mapping:** Users point their domain CNAME record to `custom.sorocart.com`.
  - **SSL Termination:** Utilize a programmable SSL provider (like Vercel's Edge Network or Cloudflare for SaaS) to automatically issue and renew Let's Encrypt certificates for custom domains.

## PWA & Offline Data Strategy
To ensure a lightweight mobile experience, the PWA will follow a "Hybrid-Offline" approach.

### 1. Installation
- **Manifest:** `manifest.json` configured for "standalone" display mode.
- **Service Worker:** Built with Serwist and webpack. The app shell precaches compiled assets and the manifest. Private routes and map tiles use network-only requests.

### 2. Offline Data Scope
Only essential, read-only data will be stored offline to keep the app performant:
- **User Profile:** Basic account info for the store owner.
- **Store Snapshot:** The most recent version of the store's JSON layout and product list (cached in `IndexedDB`).
- **Order History:** A cached list of the last 20 orders for quick reference.

### 3. Sync Logic
- **Read-Only Offline:** Customers can browse the store offline using cached data.
- **Online-Required Actions:** Payments, store layout changes, and loyalty token minting require an active connection to the Stellar network.
