import type { CashOut } from '@prisma/client';
import * as sdk from '@stellar/stellar-sdk';
import { ApiError } from '@/lib/auth/http';
import { prisma } from '@/lib/db/prisma';
import { logError } from '@/lib/log';
import { horizonBaseUrl, NETWORK_PASSPHRASE, usdcIssuer } from '@/lib/stellar/paymentConfig';
import { checkPayment } from './checkPayment';
import { createPerson, createQuote, GaianError, marketStatus, orderState, placeOrder, readCode, reportPayment, submitTestIdentity, type GaianConfig } from './client';
import type { CashOutQuote, CashOutView, PreparedCashOut } from './view';

const SHOWN = 20;
const MIN_LEFT_MS = 15_000;
// Long enough after the last moment the payment could land for the network to know about it.
const SETTLED_MS = 2 * 60_000;
const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
const busy = () => new ApiError(502, 'The bank payout service is not answering. Nothing was sent. Try again in a minute.');
const server = () => { const url = horizonBaseUrl(); return new sdk.Horizon.Server(url, { allowHttp: url.startsWith('http://') }); };

// The wallet a cash-out is paid from: the owner's own. One SoroCart created cannot add the memo each payment needs.
export async function cashOutWallet(userId: string): Promise<string | null> {
  const user = await prisma.user.findUnique({ where: { id: userId }, select: { publicKey: true, managedWallet: { select: { userId: true } } } });
  return user?.publicKey && !user.managedWallet ? user.publicKey : null;
}

async function payerOf(userId: string): Promise<string> {
  const payer = await cashOutWallet(userId);
  if (!payer) throw new ApiError(409, 'Connect your own Stellar wallet to cash out.');
  return payer;
}

async function personOf(config: GaianConfig, userId: string): Promise<string> {
  const found = await prisma.cashOutProfile.findUnique({ where: { userId } });
  if (found) return found.providerId;
  const providerId = await createPerson(config);
  // Two requests at once keep the first one's person.
  return (await prisma.cashOutProfile.upsert({ where: { userId }, create: { userId, providerId }, update: {} })).providerId;
}

async function approve(config: GaianConfig, person: string, country: string): Promise<void> {
  for (let look = 0; look < 8; look++) {
    const status = await marketStatus(config, person, country);
    if (status === 'APPROVED') return;
    if (status === 'REJECTED') throw new ApiError(409, 'The bank payout service does not allow payouts to this country for your account.');
    if (look === 0 && status === 'NOT_STARTED') await submitTestIdentity(config, person);
    await pause(look < 2 ? 1000 : 2500);
  }
  throw new ApiError(409, 'The bank payout service is still setting up your account. Try again in a minute.');
}

export async function quoteCashOut(config: GaianConfig, userId: string, input: { code: unknown; amount: unknown }): Promise<CashOutQuote> {
  const code = typeof input.code === 'string' ? input.code.trim() : '';
  if (!code || code.length > 1000) throw new ApiError(400, 'Paste the text of your bank QR code.');
  const amount = typeof input.amount === 'string' && /^\d{1,12}(\.\d{1,2})?$/.test(input.amount) ? Number(input.amount) : 0;
  if (amount <= 0) throw new ApiError(400, 'Enter an amount above zero, with up to 2 decimals.');
  const payer = await payerOf(userId);
  try {
    const person = await personOf(config, userId);
    const bank = await readCode(config, code, person);
    if (!bank) throw new ApiError(400, 'This is not a bank QR code we can pay.');
    if (bank.amount && bank.amount !== amount) throw new ApiError(400, `This code only accepts exactly ${bank.amount}.`);
    await approve(config, person, bank.country);
    const { quoteId, expiresAt, fee, accountName, ...quote } = await createQuote(config, { qrString: code, amount, country: bank.country, userId: person, fromAddress: payer });
    const { id } = await prisma.cashOut.create({ data: { userId, payer, quoteId, expiresAt, ...quote } });
    return { id, fee, accountName, expiresAt: expiresAt.toISOString(), ...quote };
  } catch (error) {
    if (!(error instanceof GaianError)) throw error;
    if (error.code === 'QR_INVALID') throw new ApiError(400, 'This is not a bank QR code we can pay.');
    logError('cash-out quote failed', error);
    if (error.status && error.status >= 400 && error.status < 500 && ![401, 403, 429].includes(error.status)) throw new ApiError(400, 'The bank payout service refused this code or amount. Check both and try again.');
    throw busy();
  }
}

// Turns a quote the owner agreed to into an order, and returns the payment for their wallet to sign.
export async function prepareCashOut(config: GaianConfig, userId: string, id: unknown, now: Date): Promise<PreparedCashOut> {
  const row = typeof id === 'string' ? await prisma.cashOut.findFirst({ where: { id, userId } }) : null;
  const issuer = usdcIssuer();
  if (!row || !issuer) throw new ApiError(404, 'This cash-out was not found.');
  const late = new ApiError(409, 'This offer has expired. Nothing was sent. Get a new one.');
  if (row.expiresAt.getTime() - now.getTime() < MIN_LEFT_MS) throw late;
  if ((await prisma.cashOut.updateMany({ where: { id: row.id, status: 'QUOTED' }, data: { status: 'ORDERED' } })).count !== 1) throw late;
  try {
    const order = await placeOrder(config, row.quoteId);
    const expected = { payer: row.payer, amount: row.amount.toFixed(), usdcIssuer: issuer, networkPassphrase: NETWORK_PASSPHRASE };
    const tx = checkPayment(sdk, order.transaction, { ...expected, depositAddress: order.depositAddress, memo: order.memo });
    await prisma.cashOut.update({ where: { id: row.id }, data: { orderId: order.orderId, txHash: Buffer.from(tx.hash()).toString('hex') } });
    return { transaction: order.transaction, ...expected };
  } catch (error) {
    logError('cash-out order failed', error, { cashOutId: row.id });
    if (error instanceof GaianError && error.code === 'CONFLICT') throw late;
    throw busy();
  }
}

// Sends the signed payment. Only the transaction prepared for this cash-out is accepted.
export async function sendCashOut(config: GaianConfig, userId: string, input: { id: unknown; transaction: unknown }, now: Date): Promise<CashOutView> {
  const row = typeof input.id === 'string' ? await prisma.cashOut.findFirst({ where: { id: input.id, userId } }) : null;
  if (!row?.txHash) throw new ApiError(404, 'This cash-out was not found.');
  if (row.status !== 'ORDERED') return toView(await advance(config, row, now));
  let tx: sdk.Transaction;
  try {
    tx = sdk.TransactionBuilder.fromXDR(String(input.transaction), NETWORK_PASSPHRASE) as sdk.Transaction;
    const hash = tx.hash(), payer = sdk.Keypair.fromPublicKey(row.payer);
    if (Buffer.from(hash).toString('hex') !== row.txHash || !tx.signatures.some(({ signature }) => payer.verify(hash, signature))) throw new Error('not the prepared payment');
  } catch { throw new ApiError(400, "Sign with your account's own wallet. Nothing was sent."); }
  // Recorded first: from here on the payment may be on the network.
  await prisma.cashOut.updateMany({ where: { id: row.id, status: 'ORDERED' }, data: { status: 'SENT' } });
  try { await server().submitTransaction(tx); }
  catch (error) {
    const codes = (error as { response?: { data?: { extras?: { result_codes?: { transaction?: string; operations?: string[] } } } } }).response?.data?.extras?.result_codes;
    // tx_bad_seq can also mean that this same payment landed a moment ago.
    if (codes && codes.transaction !== 'tx_bad_seq') {
      await prisma.cashOut.update({ where: { id: row.id }, data: { status: 'NOT_SENT' } });
      if (codes.operations?.includes('op_underfunded')) throw new ApiError(409, `Your wallet does not have ${row.amount.toFixed()} USDC. Nothing was sent.`);
      if (codes.operations?.some((c) => c === 'op_src_no_trust')) throw new ApiError(409, 'Your wallet cannot hold USDC yet. Nothing was sent.');
      throw new ApiError(409, 'Stellar did not accept the payment. Nothing was sent. Get a new offer and try again.');
    }
    logError('cash-out payment not confirmed', error, { cashOutId: row.id });
  }
  let latest: CashOut = { ...row, status: 'SENT' };
  for (let look = 0; look < 6 && latest.status === 'SENT'; look++) {
    if (look) await pause(2500);
    latest = await advance(config, latest, now);
  }
  return toView(latest);
}

const landed = async (hash: string): Promise<boolean | null> => {
  try { return (await server().transactions().transaction(hash).call()).successful; }
  catch (error) { return error instanceof sdk.NotFoundError ? false : null; }
};

// Asks where a sent cash-out stands and saves it. Safe to repeat, so a lost answer is picked up by the next look.
async function advance(config: GaianConfig, row: CashOut, now: Date): Promise<CashOut> {
  if (row.status !== 'SENT' || !row.orderId || !row.txHash) return row;
  const save = (status: string) => prisma.cashOut.update({ where: { id: row.id }, data: { status } });
  try {
    if (now.getTime() > row.expiresAt.getTime() + SETTLED_MS && (await landed(row.txHash)) === false) return await save('NOT_SENT');
    let state = await orderState(config, row.orderId);
    if (state === 'awaiting' && await reportPayment(config, row.orderId, row.txHash)) state = await orderState(config, row.orderId);
    if (state === 'completed') return await save('PAID');
    // It can only be lost at the bank if the payment reached Gaian.
    if (state === 'failed' && (await landed(row.txHash))) return await save('FAILED');
  } catch (error) {
    if (!(error instanceof GaianError)) throw error;
    logError('cash-out not confirmed', error, { cashOutId: row.id });
  }
  return row;
}

const STATES = { SENT: 'sent', PAID: 'paid', FAILED: 'failed', NOT_SENT: 'not-sent' } as const;
const toView = (row: CashOut): CashOutView => ({
  id: row.id, state: STATES[row.status as keyof typeof STATES] ?? 'not-sent', amount: row.amount.toFixed(), fiatAmount: row.fiatAmount.toNumber(), fiatCurrency: row.fiatCurrency,
  bankName: row.bankName, accountEnd: row.accountEnd, txHash: row.status === 'NOT_SENT' ? null : row.txHash, createdAt: row.createdAt.toISOString(),
});

export async function readCashOuts(config: GaianConfig, userId: string, now: Date): Promise<CashOutView[]> {
  const rows = await prisma.cashOut.findMany({ where: { userId, status: { in: Object.keys(STATES) } }, orderBy: { createdAt: 'desc' }, take: SHOWN });
  return (await Promise.all(rows.map((row) => advance(config, row, now)))).map(toView);
}
