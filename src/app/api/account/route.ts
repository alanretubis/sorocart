import { NextResponse } from 'next/server';
import { ApiError, apiRoute, readJson } from '@/lib/auth/http';
import { requireOwner, setAuthCookie } from '@/lib/auth/session';
import { DELETE_WORD } from '@/lib/account/confirm';
import { deleteOwnerAccount } from '@/lib/account/deleteOwner';
import { fystackConfig } from '@/lib/managedWallet/fystack';
import { assertWalletEmptied } from '@/lib/managedWallet/withdraw';

export const dynamic = 'force-dynamic';

// Deletes the signed-in owner's account: { confirm: 'DELETE' }, with `leaveMoney: true` to give up what is left in a
// wallet SoroCart created.
export const DELETE = apiRoute(async (request: Request) => {
  const { userId } = await requireOwner(request);
  const body = await readJson(request, 1024);
  if (body.confirm !== DELETE_WORD) throw new ApiError(400, `Type ${DELETE_WORD} to confirm.`);
  await assertWalletEmptied(fystackConfig(), userId, body.leaveMoney === true);
  await deleteOwnerAccount(userId, new Date());
  const response = NextResponse.json({ success: true });
  setAuthCookie(response, 'session', '', 0);
  setAuthCookie(response, 'challenge', '', 0);
  setAuthCookie(response, 'oauth', '', 0, 'lax');
  return response;
});
