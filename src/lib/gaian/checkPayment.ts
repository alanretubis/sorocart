// Client-safe. Gaian prepares the payment of a cash-out; nobody signs it unless it is exactly the one quoted: one USDC
// payment of that amount from that wallet, with a memo.
export interface ExpectedPayment { payer: string; amount: string; usdcIssuer: string; networkPassphrase: string; depositAddress?: string; memo?: string }

const MAX_FEE = 10_000_000; // 1 XLM

export class UnexpectedPayment extends Error {
  constructor() { super('The bank payout service prepared an unexpected payment.'); this.name = 'UnexpectedPayment'; }
}

export function checkPayment(sdk: typeof import('@stellar/stellar-sdk'), transaction: string, expected: ExpectedPayment) {
  let tx: ReturnType<typeof sdk.TransactionBuilder.fromXDR>;
  try { tx = sdk.TransactionBuilder.fromXDR(transaction, expected.networkPassphrase); } catch { throw new UnexpectedPayment(); }
  if (!(tx instanceof sdk.Transaction)) throw new UnexpectedPayment();
  const [op, ...more] = tx.operations;
  const value = tx.memo.value as string | Uint8Array | null;
  const memo = typeof value === 'string' ? value : new TextDecoder().decode(value ?? new Uint8Array());
  const right = more.length === 0 && op?.type === 'payment' && !op.source && tx.source === expected.payer && Number(tx.fee) <= MAX_FEE
    && op.asset.equals(new sdk.Asset('USDC', expected.usdcIssuer)) && Number(op.amount) === Number(expected.amount)
    && tx.memo.type === 'text' && memo !== '' && (!expected.memo || memo === expected.memo)
    && (!expected.depositAddress || op.destination === expected.depositAddress);
  if (!right) throw new UnexpectedPayment();
  return tx;
}
