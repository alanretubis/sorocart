import type { APIRequestContext } from '@playwright/test';

type Cookies = Awaited<ReturnType<APIRequestContext['storageState']>>['cookies'];

/** The latest code the e2e app "emailed" to this address (tests/e2e/helpers/fakeGoogleServer.mjs keeps it). */
export async function emailedCode(request: APIRequestContext, address: string): Promise<string> {
  const message = await request.get(`http://localhost:3101/__email?to=${encodeURIComponent(address)}`);
  if (!message.ok()) throw new Error(`No code was emailed to ${address} (${message.status()}).`);
  return (await message.json() as { code: string }).code;
}

/** Signs `request` in as the owner account with this email, by emailed code, and returns its cookies. */
export async function signInByEmail(request: APIRequestContext, address: string, baseURL: string): Promise<Cookies> {
  const headers = { Origin: new URL(baseURL).origin };
  const started = await request.post('/api/auth/email/start', { headers, data: { email: address } });
  if (!started.ok()) throw new Error(`Email sign-in start failed (${started.status()}).`);
  const verified = await request.post('/api/auth/email/verify', { headers, data: { code: await emailedCode(request, address) } });
  if (!verified.ok()) throw new Error(`Email sign-in verify failed (${verified.status()}).`);
  return (await request.storageState()).cookies;
}

/** The run's platform admin email (playwright.config.ts); tests/e2e/global-setup.ts adds it to PlatformAdmin. */
export function adminEmail(): string {
  const email = process.env.E2E_PLATFORM_ADMIN_EMAIL;
  if (!email) throw new Error('The Playwright admin fixture was not initialized.');
  return email;
}

/**
 * Cookies of the run's admin session, signed in once by emailed code in global setup. One sign-in per run:
 * the app allows one code per address a minute.
 */
export function adminCookies(): Cookies {
  const cookies = process.env.E2E_PLATFORM_ADMIN_COOKIES;
  if (!cookies) throw new Error('The Playwright admin session was not initialized.');
  return JSON.parse(cookies) as Cookies;
}
