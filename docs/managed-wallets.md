# Wallets SoroCart creates (managed wallets)

An owner without a Stellar wallet can choose **Create a wallet for me** in the account settings or when publishing. The wallet's key is kept by [Fystack](https://docs.fystack.io), and its address becomes the account's payment wallet like any connected one: it cannot be changed later, and it cannot be used to sign in. Testnet only: the code talks to Fystack's sandbox and nothing else.

## Creating

`POST /api/account/managed-wallet` creates the wallet, activates it with Testnet XLM, adds USDC, and links it to the account last, once it can receive both (`src/lib/managedWallet/create.ts`). A setup that stopped halfway continues with the same wallet when asked again. An account that already has a wallet gets a 409.

## Withdrawing

The account settings show the balance, a withdrawal form and the last 20 withdrawals.

- The sign-in must be from the last 15 minutes; otherwise the answer is 403 `sign_in_again`.
- 2 XLM stay in the wallet: Stellar locks 1.5 XLM in an account that holds USDC, and the rest pays fees.
- The receiving address must exist, and hold USDC for a USDC withdrawal. **No memo can be added**, so the form warns against sending to an exchange.
- Each withdrawal is recorded (`ManagedWithdrawal`) before Fystack is asked, and its id is Fystack's idempotency key. When an answer is lost, the next look at the wallet asks again under the same id, which cannot pay twice. Fystack remembers ids for 24 hours, so after 22 hours the withdrawal shows as not confirmed instead; look for it in the Fystack dashboard.

Deleting an account is refused while its wallet holds money, unless the owner chooses to give it up. The wallet itself stays at Fystack, named `SoroCart <account id>`.

## Setup

1. Create an API key with a secret in the Fystack sandbox, and set `FYSTACK_API_KEY` and `FYSTACK_API_SECRET` in the deployment. Without both, nothing is offered.
2. In Fystack, add a policy that allows withdrawals asked for by an API key on `STELLAR_TESTNET`, with a limit that suits you, and approve it. Without it every withdrawal waits for approval in Fystack's dashboard.
3. Update the database before the new version goes live: `ManagedWallet` and `ManagedWithdrawal` are new tables, and nothing existing changes.

Keep both keys server-side: they can move money from every wallet created here. Removing them hides the owners' balances and withdrawals, so owners cannot reach their money until they are back.

## Tests

Unit tests are in `src/lib/managedWallet/__tests__`. `tests/e2e/managed-wallet.spec.ts` uses a stand-in for Fystack. On the real sandbox, creating a wallet, adding USDC and withdrawing 5 XLM worked on 2026-12-16 ([transaction](https://stellar.expert/explorer/testnet/tx/49be7af6958aed786c015b336c8251f342a241f604b48c4a795517711820bdcf)). Sending USDC to an address that cannot hold it is refused there, as the app expects; a completed USDC withdrawal has not been confirmed yet.
