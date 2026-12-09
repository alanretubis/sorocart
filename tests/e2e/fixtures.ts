import { Keypair } from '@stellar/stellar-sdk';
import { authenticate } from './helpers/auth';
import { test as base, expect } from '@playwright/test';
import type { APIRequestContext, BrowserContext, Page, PlaywrightWorkerArgs } from '@playwright/test';
import { deleteOwner, disconnectDb } from './helpers/db';
import { StoreApi } from './helpers/store';

const AUTH_STORAGE_KEY = 'sorocart-auth-storage';
const AUTO_SAVE_STORAGE_KEY = 'sorocart-autosave';

/** A valid ephemeral classic Stellar address; no funding or network transaction. */
export function generatePublicKey(): string { return Keypair.random().publicKey(); }

export interface Owner {
  publicKey: string;
  /** The throwaway key behind publicKey, for tests that sign in again through the wallet stub. */
  keypair: Keypair;
  page: Page;
  api: StoreApi;
}

/**
 * Runs `fn` with a fresh owner (API only, no page) and always deletes the owner's rows afterwards,
 * pass or fail. The `owner` fixture uses the same cleanup.
 */
export async function withOwner<T>(
  env: { playwright: PlaywrightWorkerArgs['playwright']; baseURL: string },
  fn: (owner: { publicKey: string; keypair: Keypair; api: StoreApi; cookies: Awaited<ReturnType<typeof authenticate>> }) => Promise<T>,
): Promise<T> {
  const keypair = Keypair.random();
  const publicKey = keypair.publicKey();
  const request: APIRequestContext = await env.playwright.request.newContext({ baseURL: env.baseURL, extraHTTPHeaders: { Origin: new URL(env.baseURL).origin } });
  try {
    const cookies = await authenticate(request, keypair, env.baseURL);
    return await fn({ publicKey, keypair, api: new StoreApi(request, publicKey), cookies });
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

/** Stores the builder's auto-save choice before any navigation, unless the page has stored one already (a reload keeps the owner's choice). */
export async function seedAutoSave(context: BrowserContext, on: boolean): Promise<void> {
  await context.addInitScript(
    ([key, value]) => {
      if (window.localStorage.getItem(key) === null) window.localStorage.setItem(key, value);
    },
    [AUTO_SAVE_STORAGE_KEY, String(on)],
  );
}

export const test = base.extend<{ owner: Owner; autoSave: boolean }, { dbLifecycle: void }>({
  request: async ({ playwright, baseURL }, use) => {
    const request = await playwright.request.newContext({ baseURL, extraHTTPHeaders: { Origin: new URL(requireBaseUrl(baseURL)).origin } });
    try { await use(request); } finally { await request.dispose(); }
  },
  // The builder saves nothing by itself unless the owner switches auto-save on, so most specs
  // run with it on, as edits used to behave. A spec about the default sets `autoSave: false`.
  autoSave: [true, { option: true }],
  // Worker-scoped, automatic: every spec that imports this `test` disconnects Prisma when its worker ends.
  dbLifecycle: [
    async ({}, use) => {
      await use();
      await disconnectDb();
    },
    { scope: 'worker', auto: true },
  ],
  // One code path: the fixture is `withOwner` plus a seeded page, so cleanup is shared.
  owner: async ({ context, page, baseURL, playwright, autoSave }, use) => {
    await withOwner({ playwright, baseURL: requireBaseUrl(baseURL) }, async ({ publicKey, keypair, api, cookies }) => {
      await context.addCookies(cookies);
      await seedWallet(context, publicKey);
      await seedAutoSave(context, autoSave);
      await use({ publicKey, keypair, page, api });
    });
  },
});

export { expect };
