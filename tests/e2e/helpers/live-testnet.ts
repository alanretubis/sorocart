import { Asset, BASE_FEE, Horizon, Keypair, Networks, Operation, TransactionBuilder } from '@stellar/stellar-sdk';

export const TESTNET_HORIZON = 'https://horizon-testnet.stellar.org';
export const CIRCLE_TESTNET_ISSUER = 'GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5';
const usdc = new Asset('USDC', CIRCLE_TESTNET_ISSUER);
const horizon = new Horizon.Server(TESTNET_HORIZON);

async function submit(signer: Keypair, operation: Parameters<TransactionBuilder['addOperation']>[0]) {
  const account = await horizon.loadAccount(signer.publicKey());
  const transaction = new TransactionBuilder(account, { fee: BASE_FEE, networkPassphrase: Networks.TESTNET })
    .addOperation(operation)
    .setTimeout(60)
    .build();
  transaction.sign(signer);
  await horizon.submitTransaction(transaction);
}

export async function fundTestnetWallet(wallet: Keypair) {
  const response = await fetch(`https://friendbot.stellar.org/?addr=${wallet.publicKey()}`, {
    signal: AbortSignal.timeout(30_000),
  });
  if (!response.ok) throw new Error(`Testnet Friendbot funding failed (HTTP ${response.status}).`);
}

export async function addUsdcTrustline(wallet: Keypair) {
  await submit(wallet, Operation.changeTrust({ asset: usdc }));
}

export async function fundUsdcWallet(wallet: Keypair) {
  await fundTestnetWallet(wallet);
  await addUsdcTrustline(wallet);
}

export async function buyTestnetUsdc(wallet: Keypair) {
  const amount = '2.0000000';
  const xlm = Asset.native();
  const paths = await horizon.strictReceivePaths([xlm], usdc, amount).call();
  const quote = paths.records
    .filter((record) => Number(record.source_amount) > 0 && Number(record.source_amount) <= 500)
    .sort((first, second) => Number(first.source_amount) - Number(second.source_amount))[0];
  if (!quote) throw new Error('No Testnet route can buy 2 Circle USDC for at most 500 Testnet XLM.');
  await submit(wallet, Operation.pathPaymentStrictReceive({
    sendAsset: xlm,
    sendMax: quote.source_amount,
    destination: wallet.publicKey(),
    destAsset: usdc,
    destAmount: amount,
    path: quote.path.map((asset) => asset.asset_type === 'native'
      ? xlm
      : new Asset(asset.asset_code!, asset.asset_issuer!)),
  }));
}
