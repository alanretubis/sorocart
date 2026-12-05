import { ApiError } from '@/lib/auth/http';
import { getSession, requireOrigin } from '@/lib/auth/session';

export async function requirePlatformAdmin(request: Request): Promise<string> {
  if (request.method !== 'GET') requireOrigin(request);
  const session = await getSession(request);
  if (!session) throw new ApiError(401, 'Verify your wallet to continue.');
  const admins = (process.env.PLATFORM_ADMIN_WALLETS ?? '').split(',').map((address) => address.trim());
  if (!admins.includes(session.publicKey)) throw new ApiError(403, 'This wallet does not have platform admin access.');
  return session.publicKey;
}
