import type { OrderPaymentView } from '@/lib/shopper/orderPayment';
import { connectWallet, WalletError, type StellarWallet } from './wallets';

export type FreighterPayErrorKind =
  | 'not-installed' | 'cancelled' | 'wrong-network' | 'wrong-account' | 'unfunded'
  | 'no-trustline' | 'underfunded' | 'no-destination' | 'destination-no-trustline' | 'timeout' | 'failed';

const MESSAGES: Record<FreighterPayErrorKind, string> = {
  'not-installed': "Varial isn't installed. Install it, or scan the QR code with another wallet.",
  cancelled: 'You cancelled the payment in Varial. Nothing was sent.',
  'wrong-network': 'Varial is on another network. Switch it to Testnet, then try again.',
  'wrong-account': 'Varial signed with a different account. Nothing was sent. Try again.',
  unfunded: "Your Varial account isn't funded on Testnet yet.",
  'no-trustline': "Your Varial account can't hold USDC yet. Add a USDC trustline, then try again.",
  underfunded: "Your Varial account doesn't have enough {assetCode} for this payment and the network fee.",
  'no-destination': "The store's receiving account isn't active yet. Please contact the store.",
  'destination-no-trustline': "The store's receiving account can't accept this Testnet USDC yet.",
  timeout: "The network didn't confirm the payment in time. Don't pay again yet: this page updates once it arrives.",
  failed: "The payment didn't go through. Nothing was sent. Try again, or scan the QR code.",
};

export const FREIGHTER_FAILED_MESSAGE = MESSAGES.failed;

export class FreighterPayError extends Error {
  constructor(message: string, readonly kind: FreighterPayErrorKind) { super(message); this.name = 'FreighterPayError'; }
}

const fail = (kind: FreighterPayErrorKind, wallet: StellarWallet, assetCode = '') =>
  new FreighterPayError(MESSAGES[kind].replace('Varial', wallet).replace('{assetCode}', assetCode), kind);
const hex = (bytes: Uint8Array): string => Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
const TX_TIMEOUT_SECONDS = 180;

interface HorizonFailure { response?: { status?: number; data?: { extras?: { result_codes?: { transaction?: string; operations?: string[] } } } } }

// Horizon's refusal codes, mapped to what the shopper can do about them. Only a definite refusal (result
// codes, or a 4xx) means nothing was sent; anything else (a 5xx, a dropped connection, a client timeout)
// may have reached the network, so it is treated like a timeout: no second payment is offered.
function submissionFailure(error: unknown, assetCode: string, wallet: StellarWallet): FreighterPayError {
  const response = (error as HorizonFailure)?.response;
  const codes = response?.data?.extras?.result_codes;
  const status = response?.status;
  const definite = !!codes || (typeof status === 'number' && status >= 400 && status < 500);
  if (!definite) return fail('timeout', wallet);
  const ops = codes?.operations ?? [];
  if (ops.includes('op_underfunded') || codes?.transaction === 'tx_insufficient_balance') return fail('underfunded', wallet, assetCode);
  if (ops.includes('op_no_destination')) return fail('no-destination', wallet);
  if (ops.includes('op_src_no_trust')) return fail('no-trustline', wallet);
  if (ops.includes('op_no_trust')) return fail('destination-no-trustline', wallet);
  return fail('failed', wallet);
}

export async function payWithWallet(payment: OrderPaymentView, wallet: StellarWallet): Promise<{ txHash: string }> {
  const { destination, memo, horizonUrl, networkPassphrase, assetCode } = payment;
  const usdc = assetCode === 'USDC';
  if (!payment.payable || payment.paymentStatus !== 'UNPAID' || !destination || !memo || !horizonUrl || (usdc && !payment.usdcIssuer)) throw fail('failed', wallet);
  if (!usdc && assetCode !== 'XLM') throw fail('failed', wallet);

  try {
    const sdk = await import('@stellar/stellar-sdk');
    const { address, signTransaction } = await connectWallet(wallet, networkPassphrase, 'pay');
    const server = new sdk.Horizon.Server(horizonUrl, { allowHttp: horizonUrl.startsWith('http://') });
    let account: Awaited<ReturnType<typeof server.loadAccount>>;
    try { account = await server.loadAccount(address); }
    catch (error) { throw fail(error instanceof sdk.NotFoundError ? 'unfunded' : 'failed', wallet); }

    const asset = usdc ? new sdk.Asset('USDC', payment.usdcIssuer as string) : sdk.Asset.native();
    if (usdc && !account.balances.some((b) => 'asset_code' in b && b.asset_code === 'USDC' && 'asset_issuer' in b && b.asset_issuer === payment.usdcIssuer)) throw fail('no-trustline', wallet);

    const tx = new sdk.TransactionBuilder(account, { fee: sdk.BASE_FEE, networkPassphrase })
      .addOperation(sdk.Operation.payment({ destination, asset, amount: payment.amount }))
      .addMemo(sdk.Memo.text(memo))
      .setTimeout(TX_TIMEOUT_SECONDS)
      .build();
    const signedTx = sdk.TransactionBuilder.fromXDR(await signTransaction(tx.toXDR()), networkPassphrase);
    const hash = tx.hash();
    if (hex(signedTx.hash()) !== hex(hash)) throw fail('wrong-account', wallet);
    // Verify each alternate wallet signature with the selected account and Testnet hash.
    if (wallet !== 'Varial') {
      const signer = sdk.Keypair.fromPublicKey(address);
      if (!signedTx.signatures.some(({ signature }) => signer.verify(hash, signature))) {
        throw fail('wrong-account', wallet);
      }
    }
    try {
      const result = await server.submitTransaction(signedTx);
      return { txHash: result.hash };
    } catch (error) {
      throw submissionFailure(error, assetCode, wallet);
    }
  } catch (error) {
    if (error instanceof FreighterPayError) throw error;
    if (error instanceof WalletError) throw fail(error.kind, wallet);
    throw fail('failed', wallet);
  }
}

export function payWithFreighter(payment: OrderPaymentView) {
  return payWithWallet(payment, 'Varial');
}
