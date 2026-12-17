// The owner's wallet signs the payment of a cash-out, after this checks it is the one they agreed to.
import { connectWallet, WalletError, type StellarWallet } from '@/lib/stellar/wallets';
import { checkPayment, UnexpectedPayment } from './checkPayment';
import type { CashOutQuote, PreparedCashOut } from './view';

const MESSAGES: Record<WalletError['kind'], string> = {
  'not-installed': "isn't installed.", cancelled: 'was cancelled. Nothing was sent.', 'wrong-network': 'is on another network. Switch it to Testnet, then try again.',
  'wrong-account': 'signed with a different account. Nothing was sent.', failed: "couldn't sign this. Nothing was sent. Try again.",
};

export async function signCashOut(prepared: PreparedCashOut, quote: CashOutQuote, wallet: StellarWallet): Promise<string> {
  try {
    const sdk = await import('@stellar/stellar-sdk');
    const { address, signTransaction } = await connectWallet(wallet, prepared.networkPassphrase, 'pay');
    if (address !== prepared.payer) throw new Error(`Switch ${wallet} to your account's wallet: ${prepared.payer.slice(0, 4)}…${prepared.payer.slice(-4)}. Nothing was sent.`);
    // The amount on the page, not the one in the answer.
    checkPayment(sdk, prepared.transaction, { ...prepared, amount: quote.amount });
    return await signTransaction(prepared.transaction);
  } catch (error) {
    if (error instanceof WalletError) throw new Error(`${wallet} ${MESSAGES[error.kind]}`);
    if (error instanceof UnexpectedPayment) throw new Error(`${error.message} Nothing was sent.`);
    throw error;
  }
}
