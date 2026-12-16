import { Account, Contract, Networks, rpc, scValToNative, TransactionBuilder, xdr } from '@stellar/stellar-sdk';
import type { Rates } from '@/lib/approximatePrice';
import { paymentsEnabled } from './paymentConfig';

// Reflector's public price contracts on Testnet (https://reflector.network/docs): crypto prices, and currency rates.
// Both quote in US dollars. They are read by simulation, which needs no account, signature or fee.
const CRYPTO = 'CCYOZJCOPG34LLQQ7N24YXBM7LL62R7ONMZ3G6WZAAYPB5OYKOMJRN63';
const CURRENCIES = 'CCSSOHTBL3LEWUCBBEB5NJFC2OKFRC74OWEIJIZLRJBGAAU4VMU5NV4W';
const RPC_URL = 'https://soroban-testnet.stellar.org';
const NO_ACCOUNT = 'GAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAWHF';
const ASSET_CODES = ['XLM', 'USDC'];
const CURRENCY_CODES = ['EUR', 'GBP', 'CHF', 'CAD', 'MXN', 'ARS', 'BRL', 'THB'];
const DECIMALS = 14;
const TIMEOUT_MS = 8_000;
const KEEP_MS = 5 * 60_000;
const RETRY_MS = 30_000;
const MAX_AGE_SECONDS = 60 * 60;

// The dollar price of one unit, or null when the contract has none from the last hour.
async function lastPrice(server: rpc.Server, contract: string, code: string): Promise<number | null> {
  const asset = xdr.ScVal.scvVec([xdr.ScVal.scvSymbol('Other'), xdr.ScVal.scvSymbol(code)]);
  const transaction = new TransactionBuilder(new Account(NO_ACCOUNT, '0'), { fee: '100', networkPassphrase: Networks.TESTNET })
    .addOperation(new Contract(contract).call('lastprice', asset)).setTimeout(30).build();
  const simulated = await server.simulateTransaction(transaction);
  if (rpc.Api.isSimulationError(simulated) || !simulated.result) return null;
  const found = scValToNative(simulated.result.retval) as { price: bigint; timestamp: bigint } | null;
  if (!found || Date.now() / 1000 - Number(found.timestamp) > MAX_AGE_SECONDS) return null;
  const price = Number(found.price) / 10 ** DECIMALS;
  return Number.isFinite(price) && price > 0 ? price : null;
}

async function fetchRates(): Promise<Rates | null> {
  const server = new rpc.Server(RPC_URL, { timeout: TIMEOUT_MS });
  const read = async (contract: string, codes: string[]) => {
    const settled = await Promise.allSettled(codes.map((code) => lastPrice(server, contract, code)));
    return Object.fromEntries(settled.flatMap((result, i) => (result.status === 'fulfilled' && result.value !== null ? [[codes[i], result.value]] : [])));
  };
  const [assets, currencies] = await Promise.all([read(CRYPTO, ASSET_CODES), read(CURRENCIES, CURRENCY_CODES)]);
  return Object.keys(assets).length ? { assets, currencies } : null;
}

let kept: { until: number; rates: Promise<Rates | null> } | null = null;

// Rates for showing roughly what a price is worth; never for what a shopper pays. Null when they cannot be read, or
// with APPROXIMATE_PRICES=off. Kept for five minutes, a failure for 30 seconds.
export function readRates(): Promise<Rates | null> {
  if (process.env.APPROXIMATE_PRICES === 'off' || !paymentsEnabled()) return Promise.resolve(null);
  const now = Date.now();
  if (kept && now < kept.until) return kept.rates;
  const entry = { until: now + KEEP_MS, rates: fetchRates().catch(() => null) };
  kept = entry;
  void entry.rates.then((rates) => { if (!rates) entry.until = now + RETRY_MS; });
  return entry.rates;
}
