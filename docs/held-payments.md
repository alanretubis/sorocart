# Payments held until delivery

A store can have USDC payments held until the shopper accepts delivery. It is off by default, under **Payment settings** on the Orders page, and applies to orders placed after it is turned on. XLM orders always pay the store directly. Testnet only.

| What happens | Where the money goes |
|---|---|
| The shopper presses **I received my order** | The store |
| The store cancels the order | Back to the shopper |
| 14 days pass after **Mark fulfilled** with no open problem | The store |
| The shopper reported a problem | It stays held until they accept, the problem is closed, or an admin decides at `/admin` |

[Trustless Work](https://docs.trustlesswork.com) keeps 0.3% of each payment or refund.

## How it works

Each order gets its own Trustless Work contract on Stellar, made when the shopper pays. The shopper signs twice, to pay and to accept. The store signs nothing. SoroCart's own account makes the contract and sends the money on; it can only send it to the shopper or the store.

- The code is in `src/lib/escrow`. `held.ts` has the steps, and `HeldPayment` is the record of one order.
- Every transaction the service prepares is decoded and must be exactly the expected call before anyone signs it (`checkCall.ts`), in the shopper's browser and again on the server.
- What is held, paid or refunded is read from the contract on the network (`contract.ts`), never from the service's answer.
- The decision is saved once, then carried out. If a step fails, the next visit to the order or an order list continues from where the contract stands. There is no scheduled job, so an automatic release happens when someone next looks.
- The shopper must accept with the wallet that paid.
- In the Commission billing mode, the fee is recorded when the store is paid, never for a refund.

## Setup

1. Create a Testnet API key at [dapp.trustlesswork.com](https://dapp.trustlesswork.com) and set `TRUSTLESS_WORK_API_KEY`.
2. Make a new Testnet account only for this and set its secret as `ESCROW_SIGNER_SECRET`. A second account, which settles disputes, is derived from it. Both need Testnet XLM for fees: about 0.1 XLM an order.
3. Update the database before the new version goes live: `Store.holdPayments` and the `HeldPayment` table are additions.

Without both settings, the switch is hidden and new orders are paid directly. **Do not remove or change them while payments are held**: only these accounts can release or refund that money.

## Tests

Unit tests are in `src/lib/escrow/__tests__`; the checker's use transactions the real service prepared. `tests/e2e/held-payments.spec.ts` runs the whole cycle against a stand-in (`tests/e2e/helpers/fakeEscrowServer.mjs`, port 3106). On the real Testnet service, on 2026-12-17, an accepted payment of 1.5 USDC paid the store 1.4955 ([release](https://stellar.expert/explorer/testnet/tx/fa229dea0a47be8f978d9496023c8860687f428ab6b04f9241c8ed45ba1c0d19)) and a refund returned 1.4955 ([refund](https://stellar.expert/explorer/testnet/tx/e62183c0e3169db6a34858d6fbb1b49f4b61a8e09d39364ffc0dd07f8a24d9c8)).
