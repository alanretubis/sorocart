# Infrastructure & Domain Strategy: SoroCart

## Domain Architecture
SoroCart will support a multi-tier domain strategy to provide professional branding for store owners.

Subdomains and custom domains are on hold until a production domain is available. Storefronts use `/s/{handle}`; old `/store/{publicKey}` links redirect there. [Delivery order](roadmap.md#current-delivery-order)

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

## PWA and offline storefronts

The production app registers its Serwist worker on HTTPS or loopback. The standalone manifest includes 192px and 512px installation icons. A new worker activates when its precache installs successfully. It clears saved HTML from earlier builds so offline pages only reference assets from the active build. Compiled assets and icons are precached with the manifest.

Public storefront pages and published layout and catalog responses are fetched from the network first. On a network failure, the worker can use a recent copy from Cache Storage. The page and data caches each hold up to 24 responses for 24 hours, with separate size limits for HTML and JSON. Previously viewed bundled starter images have a separate bounded cache. Storefront search URLs and images from external hosts use the network.

Opening the app offline shows links to saved storefront pages. A saved storefront displays a read-only view with its catalog and page navigation. Reload after reconnecting to shop. Wallet sessions, owner drafts, cart, checkout, orders, and map tiles use the network. On activation the worker removes private entries and map tiles from legacy request caches.
