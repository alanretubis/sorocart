# Soroban Smart Contract Logic: SoroCart

## Overview
SoroCart will utilize **Soroban**, the Stellar smart contract platform, to handle trustless commerce operations. By moving core business logic on-chain, we eliminate the need for a centralized intermediary for funds management.

## Core Contract Modules

### 1. Order Escrow Contract
To protect both buyers and sellers, an escrow system will be implemented:
- **Payment Locking:** When a customer purchases an item, funds are sent to the Escrow Contract rather than directly to the seller.
- **Condition-Based Release:** 
  - **Success:** Funds are released to the seller once the buyer confirms receipt or a shipping oracle (e.g., via API) triggers a "delivered" status.
  - **Dispute:** If a dispute is raised, funds remain locked until a resolution is reached (either via mutual agreement or a designated arbitrator).
  - **Refund:** If the order is cancelled or the seller fails to ship, funds are returned to the buyer.

### 2. Loyalty & Reward Program
Store owners can incentivize repeat customers through on-chain loyalty tokens:
- **Token Issuance:** Store owners can issue a custom "Loyalty Asset" (e.g., ).
- **Earning Logic:** The contract automatically mints/transfers loyalty tokens to the buyer's wallet after a successful escrow release.
- **Redemption:** Buyers can spend these tokens for discounts. The contract validates the token balance and applies a discount to the final price of a new order.

### 3. Store Ownership & Registry
- **Registry:** A mapping of Stellar public keys to store configurations.
- **Permissions:** Only the owner's wallet can trigger updates to the store's registered metadata or change the escrow destination.

## Transaction Flow
1. **Buyer** $\rightarrow$ **Escrow Contract** (Payment + Order ID).
2. **Escrow Contract** $\rightarrow$ **Seller** (Notification of payment).
3. **Seller** $\rightarrow$ **Escrow Contract** (Proof of shipment).
4. **Buyer/Oracle** $\rightarrow$ **Escrow Contract** (Confirmation of receipt).
5. **Escrow Contract** $\rightarrow$ **Seller** (Funds release) + **Buyer** (Loyalty Token mint).
