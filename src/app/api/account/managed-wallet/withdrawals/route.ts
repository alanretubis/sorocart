import { NextResponse } from 'next/server';
import { ApiError, apiRoute, readJson } from '@/lib/auth/http';
import { requireOwner } from '@/lib/auth/session';
import { fystackConfig, type FystackConfig } from '@/lib/managedWallet/fystack';
import { requireRecentSignIn } from '@/lib/managedWallet/recentSignIn';
import { readManagedWallet, startWithdrawal } from '@/lib/managedWallet/withdraw';
import { enforceLimit } from '@/lib/rateLimit';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

function settings(): FystackConfig {
  const config = fystackConfig();
  if (!config) throw new ApiError(404, 'SoroCart wallets are not available here.');
  return config;
}

// The account's managed wallet, its money and latest withdrawals; `wallet` is null when it has none.
export const GET = apiRoute(async (request: Request) => {
  const { userId } = await requireOwner(request);
  return NextResponse.json({ wallet: await readManagedWallet(settings(), userId, new Date()) });
});

// { id, assetCode, amount, destination }: `id` is a UUID the page makes once per withdrawal.
export const POST = apiRoute(async (request: Request) => {
  const { userId } = await requireOwner(request);
  const config = settings();
  const now = new Date();
  await enforceLimit(request, 'checkout', now);
  await requireRecentSignIn(request, now);
  const { id, assetCode, amount, destination } = await readJson(request, 1024);
  return NextResponse.json({ withdrawal: await startWithdrawal(config, userId, { id, assetCode, amount, destination }, now) });
});
