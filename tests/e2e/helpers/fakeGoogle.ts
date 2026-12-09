import type { APIRequestContext } from '@playwright/test';

/** Where the fake Google server listens (started by playwright.config.ts). */
export const FAKE_GOOGLE_URL = 'http://localhost:3101';

export interface FakeIdentity { sub: string; email: string; name?: string; emailVerified?: boolean }
export type FakeMode = 'normal' | 'deny' | 'slow-token';

// The fake keeps each test's choices in a cookie-keyed session, so the identity and mode set
// through a browser context's `request` apply to that context's sign-ins only. Parallel tests
// never see each other's settings.
export const fakeGoogle = {
  async setIdentity(request: APIRequestContext, identity: FakeIdentity): Promise<void> {
    const res = await request.post(`${FAKE_GOOGLE_URL}/__identity`, { data: identity });
    if (!res.ok()) throw new Error(`fake Google setIdentity failed (${res.status()})`);
  },
  async setMode(request: APIRequestContext, mode: FakeMode): Promise<void> {
    const res = await request.post(`${FAKE_GOOGLE_URL}/__mode`, { data: { mode } });
    if (!res.ok()) throw new Error(`fake Google setMode failed (${res.status()})`);
  },
};
