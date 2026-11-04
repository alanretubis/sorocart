import { randomInt } from 'node:crypto';
import { test as base, expect } from '@playwright/test';
import type { APIRequestContext, Page, PlaywrightWorkerArgs } from '@playwright/test';
import { deleteOwner } from './helpers/db';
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

export const test = base.extend<{ owner: Owner }>({
  owner: async ({ context, page, baseURL, playwright }, use) => {
    const publicKey = generatePublicKey();
    const request = await playwright.request.newContext({ baseURL });
    try {
      // Seed the wallet session before any navigation (zustand persist shape, version 0).
      await context.addInitScript(
        ([key, value]) => window.localStorage.setItem(key, value),
        [AUTH_STORAGE_KEY, JSON.stringify({ state: { publicKey, isConnected: true }, version: 0 })],
      );
      await use({ publicKey, page, api: new StoreApi(request, publicKey) });
    } finally {
      await request.dispose();
      await deleteOwner(publicKey);
    }
  },
});

export { expect };
