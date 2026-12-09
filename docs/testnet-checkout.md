# Stellar Testnet checkout demo

SoroCart verifies direct payments on Stellar Testnet. This walkthrough uses Circle’s Testnet USDC issuer, `GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5`, and `https://horizon-testnet.stellar.org`. Check [Circle’s official issuer list](https://developers.circle.com/stablecoins/usdc-contract-addresses) when setting up an environment.

## Browse the flow

1. Start SoroCart using the [local setup](../README.md#-getting-started-local-development). Set `STELLAR_USDC_ISSUER` to the issuer above. Configure one [shopper sign-in method](shopper-authentication.md).
2. Use separate merchant and shopper wallets on Stellar Testnet. Fund them with Testnet XLM for reserves and fees. Add a USDC trustline to the Circle issuer in each wallet and fund the shopper’s wallet with Testnet USDC from the [Circle faucet](https://faucet.circle.com/).
3. Sign in as the merchant. Add an in-stock product priced in USDC and publish the storefront with the product visible.
4. Open the published storefront in a separate browser profile. Sign in as the shopper, add the product to the cart, and place the order.
5. On the order page, choose a connected Stellar wallet. Check the asset, amount, destination, and order memo before approving the payment. Wait for **Payment received** and open **View transaction** to verify the Stellar Testnet record. In the merchant’s **Orders**, verify that the same order is **Paid**.

## Run the browser demo

Follow the [Docker browser-test setup](testing.md) and provision a disposable PostgreSQL database named `sorocart_test`. Inside the Playwright container, set `E2E_DATABASE_URL` to that database and run:

```bash
bash scripts/test-db.sh
npm run test:e2e -- --config=playwright.testnet.config.ts
```

The demo creates disposable merchant and shopper wallets, funds them using Stellar Friendbot, and sources Circle Testnet USDC for the shopper through a Testnet path payment. It starts with the merchant’s account active and the USDC trustline missing. The order page withholds payment until the merchant adds the trustline and the shopper rechecks the receiving wallet. The fixture supplies shopper sign-in and the Varial bridge, and places the order through SoroCart’s checkout API. The wallet signs for Testnet, and the app submits and verifies the USDC payment on Horizon. The run requires live Testnet liquidity and outbound access to Friendbot and Horizon. The Playwright report includes the shopper receipt and merchant order, and the terminal output includes the public transaction hash.
