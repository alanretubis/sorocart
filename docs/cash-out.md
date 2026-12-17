# Cashing out to a bank

An owner with their own Stellar wallet can turn USDC into money in a bank under **Account settings > Cash out**. [Gaian](https://developer.gaian.network) makes the payout from the text of a bank QR code. It is a test feature: the code talks only to Gaian's sandbox, which uses Stellar Testnet and simulates the bank payment.

## How it works

1. **Offer.** SoroCart registers the account with Gaian once, using a **made-up identity** that the sandbox approves. No real identity or document is asked for. Gaian reads the code and quotes the USDC to pay, its fee included.
2. **Payment.** Gaian prepares the Stellar payment. It must be exactly the one quoted (`checkPayment.ts`), checked on the server and again in the browser before the wallet opens.
3. **Payout.** The server accepts only that transaction, signed by the account's wallet, and submits it. Gaian then pays the bank.

The transaction's hash is saved before anyone signs, so a lost answer is picked up the next time the owner opens the settings, and nothing is paid twice. The `CashOut` record keeps the bank's name and the last 4 digits of the account, never the code.

A wallet SoroCart created cannot cash out: each payment needs a memo, which [managed wallets](managed-wallets.md) cannot add.

## Setup

1. Switch [Gaian's portal](https://client-admin.gaian.network) to the sandbox, create an API key, and set `GAIAN_API_KEY` and `GAIAN_API_SECRET`. Without both, nothing is offered.
2. Update the database before the new version goes live: `CashOutProfile` and `CashOut` are new tables.

Real payouts would need real identity checks, a production key and a legal review. None of that is built.

## Tests

Unit tests are in `src/lib/gaian/__tests__`; the payment check uses one the sandbox really prepared. `tests/e2e/cash-out.spec.ts` uses a stand-in (`tests/e2e/helpers/fakeGaianServer.mjs`, port 3107). On the real sandbox, on 2026-12-16, 5.2315443 USDC paid out 130,000 VND ([payment](https://stellar.expert/explorer/testnet/tx/7b67dc01a6bbb7c3a0116464c0176bfeb65345896eaec25ce649e92ba6f9c353)). The earlier QR checks are in the [sandbox pilot](gaian-sandbox.md).
