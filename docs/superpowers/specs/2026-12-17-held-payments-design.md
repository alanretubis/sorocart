# Held payments: pay the merchant when the shopper accepts delivery

Status: approach approved by the owner (2026-12-17). The whole cycle was run on the real Testnet service first; see Evidence.

## What people see

- **Owner:** **Hold payments until delivery** in Payment settings, off by default. It applies to new USDC orders. XLM orders still pay the merchant directly.
- **Shopper:** pays USDC once, sees that the money is held, and presses **I received my order** when it arrives. Two signatures in total.
- **Merchant:** gets the USDC after the shopper accepts. The merchant signs nothing, so any wallet works, including one SoroCart created.
- **Admin:** decides an order whose shopper reported a problem: pay the merchant or refund the shopper.

| What happens | Money |
| --- | --- |
| Shopper accepts | To the merchant |
| Owner cancels the order | Back to the shopper |
| 14 days after **Mark fulfilled**, no open problem | To the merchant |
| A problem is open | Stays held until the shopper accepts, the problem is closed, or an admin decides |

Trustless Work keeps 0.3% of whatever leaves, refunds included. Shoppers and owners are told before they pay or turn it on.

## How it works

One Trustless Work single-release contract per order, on Testnet.

| Role | Who |
| --- | --- |
| Approver | The shopper's wallet |
| Receiver, service provider | The store's receiving address when the contract was made |
| Platform, release signer | SoroCart's account |
| Dispute resolver | A second SoroCart account: the service does not let the resolver open a dispute |

Both SoroCart accounts come from one secret (`ESCROW_SIGNER_SECRET`); the second is derived from it. They hold test XLM for fees and never receive order money. They can send held money to the shopper or the merchant, so both must trust SoroCart; the Terms say so.

- **Nothing is taken on trust from the service.** Each transaction it prepares is decoded and must be exactly the expected call: signer, contract, function, arguments, the one USDC transfer it may make, and a fee of at most 1 XLM. The shopper's browser checks before the wallet opens and the server checks again before sending. A new contract is read from the network and must match the order before the shopper is asked to pay.
- **The network decides what happened.** Held, released and refunded are read from the contract, never from the service's answer.
- **One decision per order.** `intent` is set once, in the same transaction as the cancel, accept or admin decision. The steps after it can be repeated safely: each reads the contract and does only what is missing. They run when someone opens the order; there is no scheduled job.
- A held order has no payment memo, so the direct payment check never sees it.
- A payment that lands after the order was cancelled is refunded.

## Data

`Store.holdPayments`, and `HeldPayment`, one per order: status (`WAITING`, `HELD`, `RELEASED`, `REFUNDED`), contract, the shopper's and receiving addresses, the payment and payout transactions, the intent, and when it is released without an answer. Both are additions.

An owner cannot delete the account while money is held.

## Not included

Partial refunds, XLM, splitting a payment, and messages about the 14 days.

## Evidence (Testnet, 2026-12-17)

- Accepted: paid 1.5 USDC, merchant received 1.4955: [release](https://stellar.expert/explorer/testnet/tx/fa229dea0a47be8f978d9496023c8860687f428ab6b04f9241c8ed45ba1c0d19)
- Refunded: paid 1.5 USDC, shopper received 1.4955: [refund](https://stellar.expert/explorer/testnet/tx/e62183c0e3169db6a34858d6fbb1b49f4b61a8e09d39364ffc0dd07f8a24d9c8)
