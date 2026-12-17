# How SoroCart uses Stellar

SoroCart takes a shop from a blank page to money in a bank. Each step that touches money happens on Stellar, where anyone can check it. Everything runs on **Testnet**.

| Step | What happens on Stellar | Built with |
|---|---|---|
| 1. The shop opens | The owner proves they hold a wallet by signing a message, or gets a wallet made for them | SEP-53, Stellar SDK, [Fystack](https://docs.fystack.io) |
| 2. The shopper sees a price | Two price contracts are read, so "4 USDC" also says what it is worth in dollars or the shopper's currency | [Reflector](https://reflector.network/docs) on Soroban |
| 3. The shopper pays | XLM or USDC goes from the shopper's wallet to the store, or into a contract for that order | Stellar SDK, SEP-7, [Trustless Work](https://docs.trustlesswork.com) on Soroban |
| 4. The order arrives | The shopper's signature releases the held money to the store | Trustless Work |
| 5. The store cashes out | USDC from the store's wallet becomes a payment to a local bank QR code | [Gaian](https://developer.gaian.network/v2/introduction) |

## See it on the network

| What | Transaction |
|---|---|
| The store is paid after the shopper accepts delivery | [`fa229dea…`](https://stellar.expert/explorer/testnet/tx/fa229dea0a47be8f978d9496023c8860687f428ab6b04f9241c8ed45ba1c0d19) |
| A shopper is refunded from the contract | [`e62183c0…`](https://stellar.expert/explorer/testnet/tx/e62183c0e3169db6a34858d6fbb1b49f4b61a8e09d39364ffc0dd07f8a24d9c8) |
| A withdrawal from a wallet made for an owner | [`49be7af6…`](https://stellar.expert/explorer/testnet/tx/49be7af6958aed786c015b336c8251f342a241f604b48c4a795517711820bdcf) |
| USDC paid in for a bank payout (the bank side is simulated) | [`7b67dc01…`](https://stellar.expert/explorer/testnet/tx/7b67dc01a6bbb7c3a0116464c0176bfeb65345896eaec25ce649e92ba6f9c353) |

These came from checks of the real test services, with the same calls the app makes.

## Each part

**Wallets and sign-in.** Varial (formerly Freighter), Hana and xBull. Signing in is a signed message, so it costs nothing and moves nothing. The server makes the message, accepts it once, and checks the signature. [Wallet authentication](wallet-authentication.md)

**Wallets for owners who have none.** Fystack keeps the key. SoroCart activates the account, adds USDC and lets the owner withdraw. [Managed wallets](managed-wallets.md)

**Prices.** Reflector's crypto and currency contracts are read by simulation, which needs no account or fee. The amount is a guide; nobody pays by it.

**Direct payments.** Each order has its own memo. The server finds the payment through Horizon and accepts it only if the receiver, amount, asset **and issuer**, memo and time all match, so a look-alike "USDC" never counts. One transaction never pays two orders. Shoppers can also pay from another wallet with a SEP-7 link or QR code. [Stellar payment](stellar-payment.md)

**Held payments.** Each order gets its own Trustless Work contract. The shopper's wallet funds it and later approves the delivery. SoroCart's account can send the money to the shopper or the store and nowhere else. What is held, paid or refunded is read from the contract itself. [Held payments](held-payments.md)

**Cashing out.** Gaian quotes a bank payout in USDC, and the store's own wallet pays it. [Cashing out](cash-out.md)

## What we do to keep money safe

- A transaction prepared by someone else is decoded and must be exactly the expected one, on the server and again in the browser, before a wallet opens. Anything extra stops it: another amount, asset, receiver or operation.
- The network decides whether something was paid, never a service's answer or the browser.
- The hash or request id is saved before money moves, so a lost answer is looked up instead of paid again.
- Provider addresses and the test networks are fixed in the code. No setting can point them at real money.

## What is not on the network

Shops, products, orders and messages are in PostgreSQL. SoroCart has no contract of its own yet; it uses Reflector's and Trustless Work's. [What may come next](soroban-logic.md#planned)
