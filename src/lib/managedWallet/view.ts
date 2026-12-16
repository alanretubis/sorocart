// What the pages and the API share about managed wallets.
export const WALLET_NOT_EMPTY = 'wallet_not_empty';
export const SIGN_IN_AGAIN = 'sign_in_again';

// `unknown`: the answer was lost and it is too late to ask again safely.
export type WithdrawalState = 'pending' | 'done' | 'failed' | 'unknown';

export interface WithdrawalView {
  id: string; assetCode: string; amount: string; destination: string; state: WithdrawalState; txHash: string | null; createdAt: string;
}

export interface ManagedWalletView {
  address: string;
  // All the money, and the part that can be withdrawn. Null when they could not be read.
  balances: { XLM: string; USDC: string } | null;
  available: { XLM: string; USDC: string } | null;
  withdrawals: WithdrawalView[];
}
