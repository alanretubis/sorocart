// Client-safe: the shopper's browser checks a transaction with this before the wallet opens, and the server checks it
// again before it signs or sends. The Stellar library is passed in, so the browser can load it only when needed.
import type { Transaction, xdr } from '@stellar/stellar-sdk';

type Sdk = typeof import('@stellar/stellar-sdk');

export type ExpectedCall = { signer: string; contractId: string } & (
  | { call: 'fund'; usdcContract: string; amount: string }
  | { call: 'approve' | 'release' | 'dispute' }
  | { call: 'resolve'; to: string; amount: string }
);

const FUNCTIONS = { fund: 'fund_escrow', approve: 'approve_milestone', release: 'release_funds', dispute: 'dispute_escrow', resolve: 'resolve_dispute' } as const;
const TESTNET = 'Test SDF Network ; September 2015';
const MAX_FEE = 10_000_000; // 1 XLM

export class UnexpectedTransaction extends Error {
  constructor() { super('The payment service prepared an unexpected transaction.'); this.name = 'UnexpectedTransaction'; }
}

// Amounts have at most 7 decimals, as on the network.
export function toUnits(amount: string): bigint {
  const match = /^(\d{1,12})(?:\.(\d{1,7}))?$/.exec(amount);
  if (!match) throw new UnexpectedTransaction();
  return BigInt(match[1] + (match[2] ?? '').padEnd(7, '0'));
}

// The decoded transaction, if it is exactly the expected call and can move nothing else. Throws otherwise.
export function checkCall(sdk: Sdk, transactionXdr: string, expected: ExpectedCall): Transaction {
  try {
    const tx = sdk.TransactionBuilder.fromXDR(transactionXdr, TESTNET);
    if (matches(sdk, tx as Transaction, expected)) return tx as Transaction;
  } catch { /* unreadable: refused below */ }
  throw new UnexpectedTransaction();
}

function matches(sdk: Sdk, tx: Transaction, expected: ExpectedCall): boolean {
  const { signer, contractId } = expected;
  if ('innerTransaction' in tx || tx.source !== signer || !(Number(tx.fee) <= MAX_FEE) || tx.operations.length !== 1) return false;
  const [operation] = tx.operations;
  if (operation.type !== 'invokeHostFunction' || (operation.source && operation.source !== signer)) return false;
  if (operation.func.type !== 'hostFunctionTypeInvokeContract') return false;

  // True when `call` is this function of this contract, with arguments that pass.
  const is = (call: xdr.InvokeContractArgs, contract: string, name: string, args: (values: unknown[]) => boolean) =>
    sdk.Address.fromScAddress(call.contractAddress).toString() === contract
    && new TextDecoder().decode(call.functionName.bytes) === name
    && args(call.args.map((value) => sdk.scValToNative(value) as unknown));
  const isExpected = (call: xdr.InvokeContractArgs) => is(call, contractId, FUNCTIONS[expected.call], (args) => {
    switch (expected.call) {
      case 'fund': return args.length === 3 && args[0] === signer && args[2] === toUnits(expected.amount);
      case 'approve': return args.length === 2 && Number(args[0]) === 0 && args[1] === signer;
      // The second argument is the service's own address, which takes its fee.
      case 'release': return args.length === 2 && args[0] === signer;
      case 'dispute': return args.length === 1 && args[0] === signer;
      case 'resolve': {
        const shares = Object.entries((args[2] ?? {}) as Record<string, unknown>);
        return args.length === 3 && args[0] === signer && shares.length === 1
          && shares[0][0] === expected.to && shares[0][1] === toUnits(expected.amount);
      }
    }
  });
  if (!isExpected(operation.func.invokeContract)) return false;

  // What the signature allows: this call, and for a payment the one USDC transfer into the contract.
  return (operation.auth ?? []).every(({ credentials, rootInvocation }) => {
    if (credentials.type !== 'sorobanCredentialsSourceAccount') return false;
    if (rootInvocation.function.type !== 'sorobanAuthorizedFunctionTypeContractFn' || !isExpected(rootInvocation.function.contractFn)) return false;
    const inner = rootInvocation.subInvocations;
    if (expected.call !== 'fund') return inner.length === 0;
    const transfer = inner[0]?.function;
    return inner.length === 1 && inner[0].subInvocations.length === 0
      && transfer.type === 'sorobanAuthorizedFunctionTypeContractFn'
      && is(transfer.contractFn, expected.usdcContract, 'transfer', (args) => args.length === 3
        && args[0] === signer && args[1] === contractId && args[2] === toUnits(expected.amount));
  });
}
