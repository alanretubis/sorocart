import { ApiError } from '@/lib/auth/http';
import { appOrigin } from '@/lib/auth/session';

const unavailable = () => new ApiError(503, 'Email sign-in is temporarily unavailable. Please try again.');

export function shopperEmailEnabled(): boolean {
  return Boolean(process.env.SHOPPER_EMAIL_FROM && process.env.RESEND_API_KEY);
}

// What a code email says. The shopper and owner emails share the subject; only the body differs.
export type CodeEmailCopy = { subject: string; text: (code: string) => string };

export const SHOPPER_CODE_COPY: CodeEmailCopy = {
  subject: 'Your SoroCart sign-in code',
  text: (code) => `Your SoroCart sign-in code is ${code}. It expires in 10 minutes. If you did not request it, you can ignore this email.`,
};

export const OWNER_CODE_COPY: CodeEmailCopy = {
  subject: 'Your SoroCart sign-in code',
  text: (code) => `Your SoroCart sign-in code is ${code}. It expires in 10 minutes.`,
};

export function sendShopperCode(email: string, code: string, requestId: string): Promise<void> {
  return sendCode(email, code, requestId, SHOPPER_CODE_COPY);
}

// `requestId` is the Resend idempotency key: one email per code request, however often the send is retried.
export async function sendCode(email: string, code: string, requestId: string, copy: CodeEmailCopy): Promise<void> {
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
        from, to: [email], subject: copy.subject, text: copy.text(code),
      }),
    });
    if (!response.ok) throw unavailable();
  } catch {
    throw unavailable();
  }
}
