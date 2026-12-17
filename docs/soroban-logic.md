# Soroban contracts

SoroCart uses contracts that others have built and run, instead of writing its own escrow. A new contract that holds money needs an audit before anyone should trust it, and these are public.

## In use

| Contract | Used for | How it is called |
|---|---|---|
| Reflector's price contracts | Showing what a price is worth | `lastprice`, by simulation. No account or fee |
| Trustless Work's escrow, one per order | Holding a payment until delivery | Transactions signed by the shopper and by SoroCart; `get_escrow`, by simulation |
| The USDC token contract | Funding an escrow and checking its balance | Called by the escrow; `balance`, by simulation |

### The life of a held payment

```mermaid
sequenceDiagram
    participant Shopper
    participant SoroCart
    participant Contract as Escrow contract
    participant Store
    SoroCart->>Contract: Make a contract for this order
    Shopper->>Contract: fund_escrow (signs)
    Store->>SoroCart: Mark fulfilled
    Shopper->>Contract: approve_milestone (signs)
    SoroCart->>Contract: release_funds
    Contract->>Store: USDC, minus 0.3%
```

When an order is cancelled, or an admin decides for the shopper, SoroCart calls `dispute_escrow` and then, from a second account, `resolve_dispute`, which pays the shopper back. If the shopper never answers, the store is paid 14 days after marking the order fulfilled, unless a problem is open. Details: [held payments](held-payments.md).

## Planned

Nothing here is built.

- **Loyalty:** points a store gives after a paid order and takes back as a discount.
- **Store registry:** a public record that links a store to its owner's wallet.

A contract of our own is merged only with a successful Testnet transaction.
