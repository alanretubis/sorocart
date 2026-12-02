# Varial rename and install prompt — design

Status: approved (2026-11-18).

## Intent

The Freighter wallet was renamed **Varial** by the Stellar Development Foundation on 2026-10-29
([announcement](https://stellar.org/blog/foundation-news/freighter-is-now-varial)); `freighter.app` now redirects to
`varialwallet.com`. The owner asked for a prompt that sends shoppers to install Varial when it is not installed, and
for the app to use the new name.

## Decided

- **Payment card.** The button reads "Pay with Varial" (busy: "Waiting for Varial…"). When pressing it finds no
  wallet, the card shows, instead of an error:
  - "Varial isn't installed." (`role="alert"`)
  - an **Install Varial** link to `https://www.varialwallet.com/` (new tab; that page offers the Chrome extension and
    the iOS and Android apps);
  - an **I've installed it** button that reloads the page, so the wallet is found;
  - "Or scan the QR code with any other Stellar wallet."
  - Nothing is sent and the order stays unpaid. The other wallet messages say Varial instead of Freighter.
- **Store owner connecting a wallet** (added at the owner's request). When Connect wallet finds no wallet, the
  header's error ("Varial wallet not found. Please install the extension.") also has an **Install Varial** link (new
  tab) and an **I've installed it** button that reloads the page. It is the one header control (`WalletButton`), so
  it covers the landing page and every builder page. The install link lives in `src/lib/stellar/varial.ts`, shared
  by both prompts and the landing page.
- **Everywhere else shown to people.** The landing page's wallet help ("Get the Varial extension", linking to
  `https://www.varialwallet.com/`) and step text, and the owner's connect-wallet errors, say Varial.
- **Not changed.** The code library stays `@stellar/freighter-api` 6.0.1 (pinned, still working). Reports disagree
  on whether its successor `@stellar/varial-sdk` is published, so switching is a separate change. Code identifiers
  (`payWithFreighter`, file names) are left as they are.

## Approaches considered

1. Detect the wallet on page load and show the install prompt before any press. Rejected: the extension answers only
   when asked, and asking on load adds a request for every shopper; the press already asks.
2. **Show the prompt when the press finds no wallet (chosen).**
3. Link straight to the Chrome Web Store. Rejected: varialwallet.com picks the right store for the device.
