// The shopper's side of a held payment. The server prepares a transaction, this checks it is exactly the one expected
// before the wallet opens, and the server checks it again before sending it.
import type { OrderPaymentView } from '@/lib/shopper/orderPayment';
import { connectWallet, WalletError, type StellarWallet } from '@/lib/stellar/wallets';
import { checkCall, UnexpectedTransaction, type ExpectedCall } from './checkCall';

export class HeldPaymentError extends Error {
  constructor(message: string, readonly notInstalled = false) { super(message); this.name = 'HeldPaymentError'; }
}

const failure = (wallet: StellarWallet, kind: WalletError['kind']) => ({
  'not-installed': `${wallet} isn't installed.`,
  cancelled: `You cancelled in ${wallet}. Nothing was sent.`,
  'wrong-network': `${wallet} is on another network. Switch it to Testnet, then try again.`,
  'wrong-account': `${wallet} signed with a different account. Nothing was sent. Try again.`,
  failed: `${wallet} couldn't sign this. Nothing was sent. Try again.`,
}[kind]);

async function post(handle: string, number: string, body: object) {
  let response: Response, data: { error?: string; prepared?: { transaction: string; contractId: string; amount: string; signer?: string } | null; payment?: OrderPaymentView };
  try {
    response = await fetch(`/api/shopper/orders/${encodeURIComponent(number)}/held`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ store: handle, ...body }),
    });
    data = await response.json();
  } catch { throw new HeldPaymentError("We couldn't confirm that. Reload the page to see where your order stands before trying again."); }
  if (!response.ok) throw new HeldPaymentError(data.error || 'Something went wrong. Please try again.');
  return data;
}

async function withWallet(wallet: StellarWallet, payment: OrderPaymentView, work: (connected: Awaited<ReturnType<typeof connectWallet>>) => Promise<OrderPaymentView | null>) {
  try {
    return await work(await connectWallet(wallet, payment.networkPassphrase, 'pay'));
  } catch (error) {
    if (error instanceof HeldPaymentError) throw error;
    if (error instanceof WalletError) throw new HeldPaymentError(failure(wallet, error.kind), error.kind === 'not-installed');
    if (error instanceof UnexpectedTransaction) throw new HeldPaymentError(`${error.message} Nothing was sent.`);
    throw new HeldPaymentError('Something went wrong. Nothing was sent. Please try again.');
  }
}

// Asks the wallet to sign the checked transaction, and makes sure it signed that one and not another.
async function signed(transaction: string, expected: ExpectedCall, sign: (xdr: string) => Promise<string>): Promise<string> {
  const sdk = await import('@stellar/stellar-sdk');
  const before = checkCall(sdk, transaction, expected).hash();
  const result = await sign(transaction);
  const after = checkCall(sdk, result, expected).hash();
  if (before.length !== after.length || before.some((byte, i) => byte !== after[i])) throw new WalletError('wrong-account');
  return result;
}

export function payIntoHolding(handle: string, number: string, payment: OrderPaymentView, wallet: StellarWallet): Promise<OrderPaymentView | null> {
  return withWallet(wallet, payment, async ({ address, signTransaction }) => {
    const { prepared } = await post(handle, number, { action: 'prepare-payment', address });
    if (!prepared || !payment.usdcIssuer) throw new HeldPaymentError('Something went wrong. Nothing was sent. Please try again.');
    const sdk = await import('@stellar/stellar-sdk');
    const usdcContract = new sdk.Asset('USDC', payment.usdcIssuer).contractId(payment.networkPassphrase);
    // The amount is the one on the page, not the one in the answer.
    const transaction = await signed(prepared.transaction, { call: 'fund', signer: address, contractId: prepared.contractId, usdcContract, amount: payment.amount }, signTransaction);
    return (await post(handle, number, { action: 'pay', transaction })).payment ?? null;
  });
}

// Null when the acceptance was already on the network: the page then reads the order again.
export function acceptDelivery(handle: string, number: string, payment: OrderPaymentView, wallet: StellarWallet): Promise<OrderPaymentView | null> {
  return withWallet(wallet, payment, async ({ address, signTransaction }) => {
    const { prepared } = await post(handle, number, { action: 'prepare-acceptance' });
    if (!prepared) return null;
    if (prepared.signer !== address) throw new HeldPaymentError(`Use the wallet you paid with: ${prepared.signer?.slice(0, 4)}…${prepared.signer?.slice(-4)}.`);
    if (prepared.contractId !== payment.held?.contractId) throw new UnexpectedTransaction();
    const transaction = await signed(prepared.transaction, { call: 'approve', signer: address, contractId: prepared.contractId }, signTransaction);
    return (await post(handle, number, { action: 'accept', transaction })).payment ?? null;
  });
}
