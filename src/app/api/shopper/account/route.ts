import { NextResponse } from 'next/server';
import { ApiError, apiRoute, readJson } from '@/lib/auth/http';
import { requireOrigin, setAuthCookie } from '@/lib/auth/session';
import { DELETE_WORD } from '@/lib/account/confirm';
import { deleteShopperAccount } from '@/lib/account/deleteShopper';
import { getShopperSession } from '@/lib/shopper/shopperSession';
import { publishedStoreId } from '@/lib/shopper/store';

export const dynamic = 'force-dynamic';

// Deletes the signed-in shopper's account in this store: { store, confirm: 'DELETE' }.
export const DELETE = apiRoute(async (request: Request) => {
  requireOrigin(request);
  const body = await readJson(request, 1024);
  const storeId = await publishedStoreId(body.store);
  const session = await getShopperSession(request);
  if (!session || session.account.storeId !== storeId) throw new ApiError(401, 'Sign in to delete your account.');
  if (body.confirm !== DELETE_WORD) throw new ApiError(400, `Type ${DELETE_WORD} to confirm.`);
  await deleteShopperAccount(session.accountId, new Date());
  const response = NextResponse.json({ success: true });
  setAuthCookie(response, 'shopper', '', 0, 'lax');
  return response;
});
