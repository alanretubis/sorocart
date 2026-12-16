import { Prisma } from '@prisma/client';
import { ApiError } from '@/lib/auth/http';
import { linkWallet } from '@/lib/auth/linkWallet';
import { prisma } from '@/lib/db/prisma';
import { logError } from '@/lib/log';
import { horizonBaseUrl } from '@/lib/stellar/paymentConfig';
import { holdsUsdc, readAccount } from './account';
import { addUsdc, createWallet, FystackError, stellarAddress, type FystackConfig } from './fystack';

const TIMEOUT_MS = 10_000;
const CHECKS = 8;

const NOT_READY = 'Your wallet is still being set up. Try again in a minute.';
const FAILED = 'We could not set up your wallet. Try again in a minute.';

// A Stellar account exists only once it holds XLM. Testnet gives some away for this.
async function activate(address: string): Promise<void> {
  const response = await fetch(`${horizonBaseUrl()}/friendbot?addr=${address}`, { cache: 'no-store', signal: AbortSignal.timeout(TIMEOUT_MS * 2) });
  // 400: it was activated by another request.
  if (!response.ok && response.status !== 400) throw new Error(`Friendbot answered ${response.status}`);
}

async function walletOf(config: FystackConfig, userId: string): Promise<{ providerId: string; publicKey: string | null }> {
  const providerId = await createWallet(config, `SoroCart ${userId}`);
  try { return await prisma.managedWallet.create({ data: { userId, providerId } }); }
  catch (error) {
    if (!(error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002')) throw error;
    // Another request was first; the wallet made here stays empty and unused.
    const first = await prisma.managedWallet.findUnique({ where: { userId } });
    if (!first) throw error;
    return first;
  }
}

async function setUp(config: FystackConfig, userId: string, saved: { providerId: string; publicKey: string | null } | null, pauseMs: number): Promise<string> {
  const wallet = saved ?? await walletOf(config, userId);
  const address = wallet.publicKey ?? await stellarAddress(config, wallet.providerId);
  if (!wallet.publicKey) await prisma.managedWallet.update({ where: { userId }, data: { publicKey: address } });
  let account = await readAccount(address);
  if (!account) { await activate(address); account = await readAccount(address); }
  if (!holdsUsdc(account)) {
    await addUsdc(config, wallet.providerId);
    for (let check = 1; !holdsUsdc(account = await readAccount(address)); check++) {
      if (check >= CHECKS) throw new ApiError(503, NOT_READY);
      await new Promise((resolve) => setTimeout(resolve, pauseMs));
    }
  }
  return address;
}

// Gives an account without a wallet one whose key the wallet service keeps, and returns its address. The wallet is
// linked last, once it can receive XLM and USDC, so a store never takes payments to one that cannot. A setup that
// stopped halfway goes on from there when asked again.
export async function createManagedWallet(config: FystackConfig, userId: string, { pauseMs = 2500 } = {}): Promise<string> {
  const user = await prisma.user.findUnique({ where: { id: userId }, select: { publicKey: true, managedWallet: { select: { providerId: true, publicKey: true } } } });
  if (!user) throw new ApiError(401, 'Sign in to continue.');
  if (user.publicKey) {
    if (user.publicKey === user.managedWallet?.publicKey) return user.publicKey;
    throw new ApiError(409, 'This account already has a wallet.');
  }
  let address: string;
  try { address = await setUp(config, userId, user.managedWallet, pauseMs); }
  catch (error) {
    if (error instanceof ApiError) throw error;
    logError('managed wallet setup failed', error, { provider: error instanceof FystackError });
    throw new ApiError(502, FAILED);
  }
  await linkWallet(userId, address);
  return address;
}
