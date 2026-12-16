import { Prisma, type ManagedWithdrawal } from '@prisma/client';
import { StrKey } from '@stellar/stellar-sdk';
import { ApiError } from '@/lib/auth/http';
import { prisma } from '@/lib/db/prisma';
import { logError } from '@/lib/log';
import { usdcIssuer } from '@/lib/stellar/paymentConfig';
import { holdsUsdc, readAccount } from './account';
import { FystackError, readBalances, readWithdrawal, requestWithdrawal, type FystackConfig, type ManagedAsset, type ProviderWithdrawal } from './fystack';
import { WALLET_NOT_EMPTY, type ManagedWalletView, type WithdrawalState, type WithdrawalView } from './view';

// Stellar keeps 1.5 XLM locked in an account that holds USDC; the rest pays fees.
const KEEP_XLM = 2;
const SHOWN = 20;
// The service carries out one withdrawal per id for 24 hours. Past that, repeating a lost request could pay twice.
const REPEAT_MS = 22 * 60 * 60 * 1000;
const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
const AMOUNT = /^\d{1,12}(\.\d{1,7})?$/;

const isOpen = (status: string) => !['SUCCESS', 'FAILED', 'CANCELLED'].includes(status);

function stateOf(row: ManagedWithdrawal, now: Date): WithdrawalState {
  if (row.status === 'SUCCESS') return 'done';
  if (!isOpen(row.status)) return 'failed';
  return !row.providerId && now.getTime() - row.createdAt.getTime() > REPEAT_MS ? 'unknown' : 'pending';
}

const toView = (row: ManagedWithdrawal, now: Date): WithdrawalView => ({
  id: row.id, assetCode: row.assetCode, amount: row.amount.toFixed(), destination: row.destination,
  state: stateOf(row, now), txHash: row.txHash, createdAt: row.createdAt.toISOString(),
});

function available(balances: Record<ManagedAsset, string>): Record<ManagedAsset, string> {
  return { XLM: Prisma.Decimal.max(new Prisma.Decimal(balances.XLM).minus(KEEP_XLM), 0).toFixed(), USDC: new Prisma.Decimal(balances.USDC).toFixed() };
}

const save = (id: string, { id: providerId, status, txHash }: ProviderWithdrawal) => prisma.managedWithdrawal.update({ where: { id }, data: { providerId, status, txHash } });

// Asks the service for a recorded withdrawal. A refusal ends it. When the answer is lost it stays open, and the next
// look at the wallet asks again under the same id.
async function send(config: FystackConfig, walletId: string, row: ManagedWithdrawal): Promise<ManagedWithdrawal> {
  try {
    return await save(row.id, await requestWithdrawal(config, walletId, { id: row.id, assetCode: row.assetCode as ManagedAsset, amount: row.amount.toFixed(), destination: row.destination }));
  } catch (error) {
    if (!(error instanceof FystackError)) throw error;
    logError('managed withdrawal not confirmed', error, { withdrawalId: row.id });
    return error.retry ? row : prisma.managedWithdrawal.update({ where: { id: row.id }, data: { status: 'FAILED' } });
  }
}

async function followUp(config: FystackConfig, walletId: string, row: ManagedWithdrawal, now: Date): Promise<ManagedWithdrawal> {
  if (stateOf(row, now) !== 'pending') return row;
  if (!row.providerId) return send(config, walletId, row);
  try { return await save(row.id, await readWithdrawal(config, walletId, row.providerId)); }
  catch (error) {
    if (!(error instanceof FystackError)) throw error;
    return row;
  }
}

const walletOf = (userId: string) => prisma.managedWallet.findUnique({ where: { userId }, select: { providerId: true, publicKey: true } });

// The account's managed wallet with its money and latest withdrawals, or null when it has none. Without an answer from
// the service the balances are null and the withdrawals are as last known.
export async function readManagedWallet(config: FystackConfig, userId: string, now: Date): Promise<ManagedWalletView | null> {
  const wallet = await walletOf(userId);
  if (!wallet?.publicKey) return null;
  const rows = await prisma.managedWithdrawal.findMany({ where: { userId }, orderBy: { createdAt: 'desc' }, take: SHOWN });
  const latest = await Promise.all(rows.map((row) => followUp(config, wallet.providerId, row, now)));
  let balances: Record<ManagedAsset, string> | null = null;
  try { balances = await readBalances(config, wallet.providerId); }
  catch (error) { if (!(error instanceof FystackError)) throw error; }
  return { address: wallet.publicKey, balances, available: balances && available(balances), withdrawals: latest.map((row) => toView(row, now)) };
}

// Sends money from the account's managed wallet. `id` comes from the page, so a form sent twice is one withdrawal.
export async function startWithdrawal(config: FystackConfig, userId: string, input: { id: unknown; assetCode: unknown; amount: unknown; destination: unknown }, now: Date): Promise<WithdrawalView> {
  const { id, assetCode, amount, destination } = input;
  if (typeof id !== 'string' || !UUID.test(id)) throw new ApiError(400, 'Invalid request');
  if (assetCode !== 'XLM' && assetCode !== 'USDC') throw new ApiError(400, 'Choose XLM or USDC.');
  if (typeof amount !== 'string' || !AMOUNT.test(amount) || new Prisma.Decimal(amount).lte(0)) throw new ApiError(400, 'Enter an amount above zero, with up to 7 decimals.');
  if (typeof destination !== 'string' || !StrKey.isValidEd25519PublicKey(destination)) throw new ApiError(400, 'Enter a Stellar address. It starts with G and has 56 characters.');
  const wallet = await walletOf(userId);
  if (!wallet?.publicKey) throw new ApiError(404, 'This account has no wallet created by SoroCart.');
  if (destination === wallet.publicKey) throw new ApiError(400, 'That is this wallet. Enter another address.');

  let most: string;
  let account: Awaited<ReturnType<typeof readAccount>>;
  try {
    [most, account] = await Promise.all([readBalances(config, wallet.providerId).then((b) => available(b)[assetCode]), readAccount(destination)]);
  } catch (error) {
    logError('managed withdrawal check failed', error);
    throw new ApiError(502, 'We could not check this withdrawal, so nothing was sent. Try again in a minute.');
  }
  if (new Prisma.Decimal(amount).gt(most)) {
    throw new ApiError(400, `You can withdraw up to ${most} ${assetCode}.${assetCode === 'XLM' ? ` ${KEEP_XLM} XLM stay in the wallet to keep it open and pay fees.` : ''}`);
  }
  if (!account) throw new ApiError(400, 'This address is not active on Stellar Testnet yet.');
  if (assetCode === 'USDC' && destination !== usdcIssuer() && !holdsUsdc(account)) {
    throw new ApiError(400, 'This address cannot receive USDC yet. Its owner needs to add USDC to their wallet first.');
  }

  let row: ManagedWithdrawal;
  try { row = await prisma.managedWithdrawal.create({ data: { id, userId, assetCode, amount, destination } }); }
  catch (error) {
    if (!(error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002')) throw error;
    const first = await prisma.managedWithdrawal.findUnique({ where: { id } });
    if (first?.userId !== userId) throw new ApiError(400, 'Invalid request');
    return toView(first, now);
  }
  return toView(await send(config, wallet.providerId, row), now);
}

// Before an account is deleted: nobody can reach its managed wallet afterwards. Refused while money is left, or when
// that cannot be checked, unless the owner chose to leave it.
export async function assertWalletEmptied(config: FystackConfig | null, userId: string, leaveMoney: boolean): Promise<void> {
  if (leaveMoney) return;
  const wallet = await walletOf(userId);
  if (!wallet?.publicKey) return;
  let left: Record<ManagedAsset, string> | null = null;
  try { left = config && available(await readBalances(config, wallet.providerId)); }
  catch (error) { if (!(error instanceof FystackError)) throw error; }
  if (!left) throw new ApiError(409, 'We could not check whether your SoroCart wallet still holds money. Try again later, or choose to leave anything in it.', WALLET_NOT_EMPTY);
  if (Number(left.XLM) > 0 || Number(left.USDC) > 0) {
    throw new ApiError(409, `Your SoroCart wallet still holds money you can withdraw: ${left.XLM} XLM and ${left.USDC} USDC. Withdraw it first.`, WALLET_NOT_EMPTY);
  }
}
