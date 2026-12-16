import { NextResponse } from 'next/server';
import { ApiError, apiRoute } from '@/lib/auth/http';
import { requireOwner } from '@/lib/auth/session';
import { createManagedWallet } from '@/lib/managedWallet/create';
import { fystackConfig } from '@/lib/managedWallet/fystack';
import { enforceLimit } from '@/lib/rateLimit';

export const dynamic = 'force-dynamic';
// Setting a wallet up waits for Stellar a few times.
export const maxDuration = 60;

// Whether this deployment can make a wallet for an owner.
export const GET = apiRoute(async (request: Request) => {
  await requireOwner(request);
  return NextResponse.json({ offered: fystackConfig() !== null });
});

// Makes a wallet for the signed-in account, which has none yet.
export const POST = apiRoute(async (request: Request) => {
  const { userId } = await requireOwner(request);
  const config = fystackConfig();
  if (!config) throw new ApiError(404, 'Wallets cannot be created here.');
  await enforceLimit(request, 'signIn');
  return NextResponse.json({ wallet: await createManagedWallet(config, userId) });
});
