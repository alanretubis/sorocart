import { createHash } from 'node:crypto';
import { Keypair, StrKey } from '@stellar/stellar-sdk';

// Trustless Work prepares the transactions of a holding contract and sends them once signed. Only its development
// service is used, where Stellar is Testnet, so no setting can make this move real money.
const SERVICE = 'https://dev.api.trustlesswork.com';
const RPC = 'https://soroban-testnet.stellar.org';
const TIMEOUT_MS = 30_000;

export interface EscrowConfig {
  endpoint: string; rpcUrl: string; apiKey: string;
  // Creates contracts, pays out and opens disputes.
  platform: Keypair;
  // Settles disputes: the service does not let the account that settles one also open it.
  resolver: Keypair;
}

// `unknown` is true when the request may have been carried out; the contract on the network then tells.
export class EscrowError extends Error {
  constructor(readonly unknown: boolean, message: string) { super(message); this.name = 'EscrowError'; }
}

// Held payments, or null until both settings are there. ESCROW_TEST_ENDPOINT points the browser tests at a local
// stand-in and is honoured only on a loopback address.
export function escrowConfig(env: Record<string, string | undefined> = process.env): EscrowConfig | null {
  const { TRUSTLESS_WORK_API_KEY: apiKey, ESCROW_SIGNER_SECRET: secret, ESCROW_TEST_ENDPOINT: test, NEXT_PUBLIC_STELLAR_NETWORK } = env;
  if (!apiKey || !secret || !StrKey.isValidEd25519SecretSeed(secret) || (NEXT_PUBLIC_STELLAR_NETWORK || 'testnet') !== 'testnet') return null;
  const local = test && /^http:\/\/(localhost|127\.0\.0\.1):\d+$/.test(test) ? test : null;
  const platform = Keypair.fromSecret(secret);
  const resolver = Keypair.fromRawEd25519Seed(createHash('sha256').update(`sorocart-dispute-resolver:${secret}`).digest());
  return { endpoint: local ?? SERVICE, rpcUrl: local ? `${local}/rpc` : RPC, apiKey, platform, resolver };
}

async function call(config: EscrowConfig, path: string, body: object): Promise<Record<string, unknown>> {
  let response: Response;
  try {
    response = await fetch(`${config.endpoint}${path}`, {
      method: 'POST', cache: 'no-store', signal: AbortSignal.timeout(TIMEOUT_MS),
      headers: { 'Content-Type': 'application/json', 'x-api-key': config.apiKey }, body: JSON.stringify(body),
    });
  } catch { throw new EscrowError(true, 'The payment service did not answer'); }
  const answer = (await response.json().catch(() => null)) as Record<string, unknown> | null;
  if (response.ok && answer && answer.status === 'SUCCESS') return answer;
  const refused = response.status >= 400 && response.status < 500 && response.status !== 429;
  throw new EscrowError(!refused, `The payment service answered ${response.status}`);
}

export async function prepare(config: EscrowConfig, path: string, body: object): Promise<string> {
  const { unsignedTransaction } = await call(config, path, body);
  if (typeof unsignedTransaction !== 'string' || !unsignedTransaction) throw new EscrowError(true, 'The payment service sent an unexpected answer');
  return unsignedTransaction;
}

// Sends a signed transaction. Answers the contract's id when it created one.
export async function send(config: EscrowConfig, signedXdr: string): Promise<string | null> {
  const { contractId } = await call(config, '/helper/send-transaction', { signedXdr });
  return typeof contractId === 'string' && StrKey.isValidContract(contractId) ? contractId : null;
}
