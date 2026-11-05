import { randomInt } from 'node:crypto';
import { test as base, expect } from '@playwright/test';
import type { APIRequestContext, BrowserContext, Page, PlaywrightWorkerArgs } from '@playwright/test';
import { deleteOwner, disconnectDb } from './helpers/db';
import { StoreApi } from './helpers/store';

const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
const AUTH_STORAGE_KEY = 'sorocart-auth-storage';

/** `GTEST` + 51 random Stellar base32 characters (56 total). */
export function generatePublicKey(): string {
  let key = 'GTEST';
  for (let i = 0; i < 51; i++) key += ALPHABET[randomInt(ALPHABET.length)];
  return key;
}

export interface Owner {
  publicKey: string;
  page: Page;
  api: StoreApi;
}

/**
 * Runs `fn` with a fresh owner (API only, no page) and always deletes the owner's rows afterwards,
 * pass or fail. The `owner` fixture uses the same cleanup.
 */
export async function withOwner<T>(
  env: { playwright: PlaywrightWorkerArgs['playwright']; baseURL: string },
  fn: (owner: { publicKey: string; api: StoreApi }) => Promise<T>,
): Promise<T> {
  const publicKey = generatePublicKey();
  const request: APIRequestContext = await env.playwright.request.newContext({ baseURL: env.baseURL });
  try {
    return await fn({ publicKey, api: new StoreApi(request, publicKey) });
  } finally {
    await request.dispose();
    await deleteOwner(publicKey);
  }
}

export function requireBaseUrl(baseURL: string | undefined): string {
  if (!baseURL) throw new Error('baseURL is not configured (see playwright.config.ts)');
  return baseURL;
}

/** Writes the persisted wallet session before any navigation (zustand persist shape, version 0). */
export async function seedWallet(context: BrowserContext, publicKey: string): Promise<void> {
  await context.addInitScript(
    ([key, value]) => window.localStorage.setItem(key, value),
    [AUTH_STORAGE_KEY, JSON.stringify({ state: { publicKey, isConnected: true }, version: 0 })],
  );
}

export const test = base.extend<{ owner: Owner }, { dbLifecycle: void }>({
  // Worker-scoped, automatic: every spec that imports this `test` disconnects Prisma when its worker ends.
  dbLifecycle: [
    async ({}, use) => {
      await use();
      await disconnectDb();
    },
    { scope: 'worker', auto: true },
  ],
  // One code path: the fixture is `withOwner` plus a seeded page, so cleanup is shared.
  owner: async ({ context, page, baseURL, playwright }, use) => {
    await withOwner({ playwright, baseURL: requireBaseUrl(baseURL) }, async ({ publicKey, api }) => {
      await seedWallet(context, publicKey);
      await use({ publicKey, page, api });
    });
  },
});

export { expect };
