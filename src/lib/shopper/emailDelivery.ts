import { ApiError } from '@/lib/auth/http';
import { appOrigin } from '@/lib/auth/session';

const unavailable = () => new ApiError(503, 'Email sign-in is temporarily unavailable. Please try again.');

export function shopperEmailEnabled(): boolean {
  return Boolean(process.env.SHOPPER_EMAIL_FROM && process.env.RESEND_API_KEY);
}

export async function sendShopperCode(email: string, code: string, requestId: string): Promise<void> {
  const from = process.env.SHOPPER_EMAIL_FROM;
  const key = process.env.RESEND_API_KEY;
  if (!from || !key) throw unavailable();
  const isLoopback = (url: URL) => ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
  let url = new URL('https://api.resend.com/emails');
  if (isLoopback(new URL(appOrigin())) && process.env.SHOPPER_EMAIL_TEST_URL) {
    const target = new URL(process.env.SHOPPER_EMAIL_TEST_URL);
    if (!isLoopback(target) || !['http:', 'https:'].includes(target.protocol)) throw unavailable();
    url = target;
  }
  try {
    const response = await fetch(url, {
      method: 'POST', redirect: 'error', signal: AbortSignal.timeout(10_000),
      headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json', 'Idempotency-Key': requestId },
      body: JSON.stringify({
        from, to: [email], subject: 'Your SoroCart sign-in code',
        text: `Your SoroCart sign-in code is ${code}. It expires in 10 minutes. If you did not request it, you can ignore this email.`,
      }),
    });
    if (!response.ok) throw unavailable();
  } catch {
    throw unavailable();
  }
}
