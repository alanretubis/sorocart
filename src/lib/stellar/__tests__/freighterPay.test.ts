/** @jest-environment node */
import { Account, Asset, Horizon, Keypair, Memo, NotFoundError, Transaction, TransactionBuilder } from '@stellar/stellar-sdk';
import { getNetworkDetails, isConnected, requestAccess, signTransaction } from '@stellar/freighter-api';
import { FreighterPayError, payWithFreighter } from '@/lib/stellar/freighterPay';
import type { OrderPaymentView } from '@/lib/shopper/orderPayment';

jest.mock('@stellar/freighter-api', () => ({ isConnected: jest.fn(), requestAccess: jest.fn(), getNetworkDetails: jest.fn(), signTransaction: jest.fn() }));
jest.mock('@stellar/stellar-sdk', () => {
  const actual = jest.requireActual('@stellar/stellar-sdk');
  return { ...actual, Horizon: { ...actual.Horizon, Server: jest.fn() } };
});

const PASSPHRASE = 'Test SDF Network ; September 2015';
const shopper = Keypair.random();
const store = Keypair.random().publicKey();
const ISSUER = Keypair.random().publicKey();
const view = (over: Partial<OrderPaymentView> = {}): OrderPaymentView => ({
  payable: true, paymentStatus: 'UNPAID', assetCode: 'XLM', amount: '12.50', destination: store, memo: 'SC-ABC234DEFG', network: 'testnet',
  networkPassphrase: PASSPHRASE, usdcIssuer: null, paidAt: null, txHash: null, extraTxHashes: [], uri: 'web+stellar:pay?x', horizonUrl: 'https://horizon-testnet.stellar.org', ...over,
});

let loadAccount: jest.Mock;
let submitTransaction: jest.Mock;
const balances = (usdc = false) => [{ asset_type: 'native', balance: '100.0000000' }, ...(usdc ? [{ asset_type: 'credit_alphanum4', asset_code: 'USDC', asset_issuer: ISSUER, balance: '50.0000000' }] : [])];
const httpError = (status: number, operations?: string[]) => Object.assign(new Error(`Transaction submission failed. Server responded: ${status}`), {
  response: { status, statusText: '', data: operations ? { extras: { result_codes: { transaction: 'tx_failed', operations } } } : { status } },
});
// Signs the transaction Freighter was handed (each payment builds its own: its time bounds come from the clock).
const signedXdr = (xdr: string = (signTransaction as jest.Mock).mock.calls.at(-1)[0]) => {
  const tx = TransactionBuilder.fromXDR(xdr, PASSPHRASE) as Transaction;
  tx.sign(shopper);
  return tx;
};
const builtTx = () => TransactionBuilder.fromXDR((signTransaction as jest.Mock).mock.calls[0][0], PASSPHRASE) as Transaction;

beforeEach(() => {
  jest.clearAllMocks();
  (isConnected as jest.Mock).mockResolvedValue({ isConnected: true });
  (requestAccess as jest.Mock).mockResolvedValue({ address: shopper.publicKey() });
  (getNetworkDetails as jest.Mock).mockResolvedValue({ network: 'TESTNET', networkUrl: '', networkPassphrase: PASSPHRASE });
  (signTransaction as jest.Mock).mockImplementation(async (xdr: string) => ({ signedTxXdr: signedXdr(xdr).toXDR(), signerAddress: shopper.publicKey() }));
  loadAccount = jest.fn(async (address: string) => Object.assign(new Account(address, '100'), { balances: balances() }));
  submitTransaction = jest.fn(async (tx: Transaction) => ({ hash: Buffer.from(tx.hash()).toString('hex'), successful: true }));
  (Horizon.Server as unknown as jest.Mock).mockImplementation(() => ({ loadAccount, submitTransaction }));
});

const fails = async (p: OrderPaymentView, kind: string, message?: string) => {
  const err = await payWithFreighter(p).then(() => null, (e: unknown) => e);
  expect(err).toBeInstanceOf(FreighterPayError);
  expect((err as FreighterPayError).kind).toBe(kind);
  if (message) expect((err as FreighterPayError).message).toBe(message);
};

test('XLM: builds one payment with the memo, has Freighter sign it for Testnet, submits it and returns the hash', async () => {
  const { txHash } = await payWithFreighter(view());
  const tx = builtTx();
  expect(tx.source).toBe(shopper.publicKey());
  expect(tx.memo.type).toBe(Memo.text('x').type);
  expect(Buffer.from(tx.memo.value as Uint8Array).toString('utf8')).toBe('SC-ABC234DEFG');
  expect(tx.operations).toHaveLength(1);
  expect(tx.operations[0]).toMatchObject({ type: 'payment', destination: store, amount: '12.5000000' });
  expect((tx.operations[0] as { asset: Asset }).asset.isNative()).toBe(true);
  expect(signTransaction).toHaveBeenCalledWith(expect.any(String), { networkPassphrase: PASSPHRASE, address: shopper.publicKey() });
  const submitted = submitTransaction.mock.calls[0][0] as Transaction;
  expect(submitted.signatures).toHaveLength(1);
  expect(txHash).toBe(Buffer.from(submitted.hash()).toString('hex'));
  expect(Horizon.Server).toHaveBeenCalledWith('https://horizon-testnet.stellar.org', { allowHttp: false });
});

test('USDC: pays the configured issuer\'s USDC', async () => {
  loadAccount.mockImplementation(async (address: string) => Object.assign(new Account(address, '100'), { balances: balances(true) }));
  await payWithFreighter(view({ assetCode: 'USDC', usdcIssuer: ISSUER }));
  const asset = (builtTx().operations[0] as { asset: Asset }).asset;
  expect(asset.equals(new Asset('USDC', ISSUER))).toBe(true);
});

test('a plain-http Horizon (the loopback test server the server chose) is allowed', async () => {
  await payWithFreighter(view({ horizonUrl: 'http://localhost:3102' }));
  expect(Horizon.Server).toHaveBeenCalledWith('http://localhost:3102', { allowHttp: true });
});

test.each([
  ['not payable', { payable: false }],
  ['no destination', { destination: null }],
  ['no memo', { memo: null }],
  ['no Horizon URL', { horizonUrl: null }],
  ['already paid', { paymentStatus: 'PAID' as const }],
  ['USDC without an issuer', { assetCode: 'USDC', usdcIssuer: null }],
])('%s: fails without touching Freighter', async (_n, over) => {
  await fails(view(over), 'failed');
  expect(isConnected).not.toHaveBeenCalled();
});

test('Freighter not installed', async () => {
  (isConnected as jest.Mock).mockResolvedValue({ isConnected: false });
  await fails(view(), 'not-installed', "Varial isn't installed. Install it, or scan the QR code with another wallet.");
});

test('access refused in Freighter is a cancellation', async () => {
  (requestAccess as jest.Mock).mockResolvedValue({ address: '', error: { code: -4, message: 'The user rejected this request.' } });
  await fails(view(), 'cancelled', 'You cancelled the payment in Varial. Nothing was sent.');
});

test('Freighter on another network is refused before signing', async () => {
  (getNetworkDetails as jest.Mock).mockResolvedValue({ network: 'PUBLIC', networkUrl: '', networkPassphrase: 'Public Global Stellar Network ; September 2015' });
  await fails(view(), 'wrong-network', 'Varial is on another network. Switch it to Testnet, then try again.');
  expect(signTransaction).not.toHaveBeenCalled();
});

test('a rejected signature is a cancellation and nothing is submitted', async () => {
  (signTransaction as jest.Mock).mockResolvedValue({ signedTxXdr: '', signerAddress: '', error: { code: -4, message: 'The user rejected this request.' } });
  await fails(view(), 'cancelled');
  expect(submitTransaction).not.toHaveBeenCalled();
});

test('a signature from a different account is refused and nothing is submitted', async () => {
  (signTransaction as jest.Mock).mockImplementation(async (xdr: string) => ({ signedTxXdr: signedXdr(xdr).toXDR(), signerAddress: Keypair.random().publicKey() }));
  await fails(view(), 'wrong-account', 'Varial signed with a different account. Nothing was sent. Try again.');
  expect(submitTransaction).not.toHaveBeenCalled();
});

test('an unfunded shopper account', async () => {
  loadAccount.mockRejectedValue(new NotFoundError('Not Found', {}));
  await fails(view(), 'unfunded', "Your Varial account isn't funded on Testnet yet.");
});

test('a USDC order and no USDC trustline is caught before signing', async () => {
  await fails(view({ assetCode: 'USDC', usdcIssuer: ISSUER }), 'no-trustline', "Your Varial account can't hold USDC yet. Add a USDC trustline, then try again.");
  expect(signTransaction).not.toHaveBeenCalled();
});

test.each([
  ['op_underfunded', 'underfunded', "Your Varial account doesn't have enough XLM for this payment and the network fee."],
  ['op_no_destination', 'no-destination', "The store's receiving account isn't active yet. Please contact the store."],
  ['op_src_no_trust', 'no-trustline', undefined],
  ['op_no_trust', 'destination-no-trustline', "The store's receiving account can't accept this Testnet USDC yet."],
  ['op_line_full', 'failed', "The payment didn't go through. Nothing was sent. Try again, or scan the QR code."],
])('the network refusing with %s', async (code, kind, message) => {
  submitTransaction.mockRejectedValue(httpError(400, [code]));
  await fails(view(), kind, message);
});

test('an underfunded USDC payment names USDC', async () => {
  loadAccount.mockImplementation(async (address: string) => Object.assign(new Account(address, '100'), { balances: balances(true) }));
  submitTransaction.mockRejectedValue(httpError(400, ['op_underfunded']));
  await fails(view({ assetCode: 'USDC', usdcIssuer: ISSUER }), 'underfunded', "Your Varial account doesn't have enough USDC for this payment and the network fee.");
});

test('an insufficient fee balance (tx_insufficient_balance) is underfunded too', async () => {
  submitTransaction.mockRejectedValue(Object.assign(httpError(400, []), { response: { status: 400, data: { extras: { result_codes: { transaction: 'tx_insufficient_balance' } } } } }));
  await fails(view(), 'underfunded');
});

test('a submission timeout says not to pay again yet', async () => {
  submitTransaction.mockRejectedValue(httpError(504));
  await fails(view(), 'timeout', "The network didn't confirm the payment in time. Don't pay again yet: this page updates once it arrives.");
});

test('a submission whose outcome is unknown (dropped connection, client timeout, 5xx without result codes) is treated as a timeout, never as "nothing was sent"', async () => {
  for (const error of [new Error('socket hang up'), Object.assign(new Error('timeout of 60000ms exceeded'), { code: 'ECONNABORTED' }), httpError(502), httpError(503), httpError(500)]) {
    submitTransaction.mockRejectedValueOnce(error);
    await fails(view(), 'timeout');
  }
});

test('a definite rejection without operation codes (a 4xx) is a failure with nothing sent', async () => {
  submitTransaction.mockRejectedValue(httpError(400, []));
  await fails(view(), 'failed');
  submitTransaction.mockRejectedValue(Object.assign(httpError(400), { response: { status: 400, data: { extras: { result_codes: { transaction: 'tx_bad_seq' } } } } }));
  await fails(view(), 'failed');
});

test('a failure before submitting is a generic failure', async () => {
  (isConnected as jest.Mock).mockRejectedValue(new Error('boom'));
  await fails(view(), 'failed');
  expect(submitTransaction).not.toHaveBeenCalled();
});
