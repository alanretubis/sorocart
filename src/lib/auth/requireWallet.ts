import { ApiError } from './http';
import type { Owner } from './ownerSession';

export const WALLET_REQUIRED = 'wallet_required';

// The account's wallet, for actions that sign or receive on Stellar (publishing, refunds). An account
// without one gets 409 with code 'wallet_required', so the client can offer to connect a wallet.
export function requireWallet(owner: Owner, error = 'Connect a wallet to continue.'): string {
  if (!owner.wallet) throw new ApiError(409, error, WALLET_REQUIRED);
  return owner.wallet;
}
