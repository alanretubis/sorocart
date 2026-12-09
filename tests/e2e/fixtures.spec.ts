import { Keypair } from '@stellar/stellar-sdk';
import { authenticate } from './helpers/auth';
import { expect, generatePublicKey, requireBaseUrl, seedWallet, test, withOwner } from './fixtures';
import { deleteOwner, ownerRowCount, subscriberCount } from './helpers/db';
import { StoreApi } from './helpers/store';
import { contrastRatio, parseColor, sameRow } from './helpers/layout';
import type { StoreComponent, StoreTheme } from '../../src/types/store';

const hero = (id: string, title: string, position: number): StoreComponent => ({
  id,
  position,
  type: 'HERO',
  props: { title, subtitle: '', buttonLabel: '', buttonLink: null, align: 'center' },
});

// The header's wallet chip shows the key shortened with an ellipsis (src/lib/shortAddress.ts).
const truncated = (key: string) => `${key.slice(0, 6)}…${key.slice(-6)}`;

const THEME: StoreTheme = {
  primaryColor: '#ff0000',
  backgroundColor: '#ffffff',
  textColor: '#000000',
  fontFamily: 'Inter',
};

test.describe('owner fixture', () => {
  test.describe.configure({ mode: 'parallel' });

  test('opens the builder already connected', async ({ owner }) => {
    expect(owner.publicKey).toMatch(/^G[A-Z2-7]{55}$/);
    await owner.page.goto('/');
    await expect(owner.page.getByRole('banner').getByText(truncated(owner.publicKey))).toBeVisible();
  });

  test('a saved draft shows up in the builder after a reload', async ({ owner }) => {
    await owner.api.saveDraft({
      components: [hero('h1', 'First hero title', 0), hero('h2', 'Second hero title', 1)],
    });
    await owner.page.goto('/');
    await expect(owner.page.getByText('First hero title').first()).toBeVisible();
    await expect(owner.page.getByText('Second hero title').first()).toBeVisible();
    await owner.page.reload();
    await expect(owner.page.getByText('First hero title').first()).toBeVisible();
    expect((await owner.api.readDraft()).components).toHaveLength(2);
  });

  test('two owners at once each see only their own blocks', async ({ owner, browser, baseURL, playwright }, testInfo) => {
    const use = testInfo.project.use;
    await withOwner({ playwright, baseURL: requireBaseUrl(baseURL) }, async (second) => {
      const ctx = await browser.newContext({
        baseURL,
        viewport: use.viewport ?? undefined,
        hasTouch: use.hasTouch,
        isMobile: use.isMobile,
      });
      try {
        await ctx.addCookies(second.cookies);
        await seedWallet(ctx, second.publicKey);
        const page2 = await ctx.newPage();
        await owner.api.saveDraft({ components: [hero('a1', 'Alpha only title', 0)] });
        await second.api.saveDraft({ components: [hero('b1', 'Beta only title', 0)] });
        await Promise.all([owner.page.goto('/'), page2.goto('/')]);
        // Positive assertions first so both pages have loaded before the negative ones.
        await expect(owner.page.getByText('Alpha only title').first()).toBeVisible();
        await expect(page2.getByText('Beta only title').first()).toBeVisible();
        await expect(owner.page.getByText('Beta only title')).toHaveCount(0);
        await expect(page2.getByText('Alpha only title')).toHaveCount(0);
      } finally {
        await ctx.close();
      }
    });
  });

  test('saveDraft keeps stored fields it is not given', async ({ owner }) => {
    await owner.api.saveDraft({ components: [hero('k1', 'Kept title', 0)] });
    await owner.api.saveDraft({ theme: THEME });
    const draft = await owner.api.readDraft();
    expect(draft.components).toHaveLength(1);
    expect(draft.theme.primaryColor).toBe('#ff0000');
    await owner.api.saveDraft({ components: [hero('k1', 'Kept title', 0), hero('k2', 'Added title', 1)] });
    expect((await owner.api.readDraft()).theme.primaryColor).toBe('#ff0000');
    await owner.page.goto('/');
    await expect(owner.page.getByText('Kept title').first()).toBeVisible();
    await owner.page.reload();
    await expect(owner.page.getByText('Added title').first()).toBeVisible();
  });

  test('products and publishing work through the API', async ({ owner }) => {
    const product = await owner.api.addProduct({ name: 'Widget' });
    expect(product.name).toBe('Widget');
    await owner.api.saveDraft({ components: [hero('p1', 'Published title', 0)] });
    await owner.api.publish();
    const snapshot = await owner.api.readPublic();
    expect(snapshot.layout).toHaveLength(1);
    expect(snapshot.publishedAt).not.toBeNull();
  });
});

test.describe('cleanup', () => {
  test('deleteOwner removes every row and tolerates a missing owner', async ({ playwright, baseURL }) => {
    const keypair = Keypair.random();
    const key = keypair.publicKey();
    const ctx = await playwright.request.newContext({ baseURL, extraHTTPHeaders: { Origin: new URL(requireBaseUrl(baseURL)).origin } });
    try {
      await authenticate(ctx, keypair, requireBaseUrl(baseURL));
      const res = await ctx.post('/api/store/products', {
        data: { publicKey: key, name: 'Temp', priceAmount: 1 },
      });
      expect(res.status()).toBe(201);
      expect(await ownerRowCount(key)).toBeGreaterThan(0);
      await deleteOwner(key);
      expect(await ownerRowCount(key)).toBe(0);
      await deleteOwner(key); // already gone: must not throw
    } finally {
      await ctx.dispose();
      await deleteOwner(key);
    }
  });

  test('deleteOwner removes the newsletter subscriptions with the store', async ({ playwright, baseURL }) => {
    const keypair = Keypair.random();
    const key = keypair.publicKey();
    const ctx = await playwright.request.newContext({ baseURL, extraHTTPHeaders: { Origin: new URL(requireBaseUrl(baseURL)).origin } });
    try {
      await authenticate(ctx, keypair, requireBaseUrl(baseURL));
      const api = new StoreApi(ctx, key);
      await api.saveDraft({ components: [hero('n1', 'Newsletter store', 0)] });
      await api.publish();
      const res = await ctx.post('/api/store/newsletter', { data: { publicKey: key, email: 'cleanup@example.com' } });
      expect(res.status()).toBe(201);
      expect(await subscriberCount(key)).toBe(1);
      // ownerRowCount counts the subscription too: user + store + subscription.
      expect(await ownerRowCount(key)).toBe(3);
      await deleteOwner(key);
      expect(await subscriberCount(key)).toBe(0);
      expect(await ownerRowCount(key)).toBe(0);
    } finally {
      await ctx.dispose();
      await deleteOwner(key);
    }
  });
});

test.describe('owner fixture cleanup on failure', () => {
  test.describe.configure({ mode: 'serial' });
  const keys: string[] = [];

  test('a failing test using the owner fixture', async ({ owner }) => {
    test.fail(); // expected to fail: the body throws after creating rows
    keys.push(owner.publicKey);
    await owner.api.saveDraft({ components: [hero('f1', 'Doomed', 0)] });
    await owner.api.addProduct({ name: 'Doomed product' });
    expect(await ownerRowCount(owner.publicKey)).toBeGreaterThan(0);
    throw new Error('simulated failure');
  });

  test('the failed test left no rows behind', async () => {
    expect(keys).toHaveLength(1);
    expect(await ownerRowCount(keys[0])).toBe(0);
  });
});

test.describe('layout helpers (pure)', () => {
  test('contrastRatio', () => {
    expect(contrastRatio('rgb(0, 0, 0)', 'rgb(255, 255, 255)')).toBeCloseTo(21, 1);
    expect(contrastRatio('rgb(255,255,255)', 'rgb(255,255,255)')).toBeCloseTo(1, 2);
    expect(contrastRatio('rgba(119, 119, 119, 1)', 'rgb(255, 255, 255)')).toBeGreaterThan(4.4);
    expect(contrastRatio('rgba(0,0,0,1)', 'rgb(255,255,255)')).toBeCloseTo(21, 1);
  });

  test('contrastRatio refuses translucent colours', () => {
    expect(() => contrastRatio('rgba(0,0,0,0.5)', 'rgb(255,255,255)')).toThrow(/alpha/i);
    expect(() => contrastRatio('rgb(0,0,0)', 'rgba(255,255,255,0.2)')).toThrow(/alpha/i);
  });

  test('parseColor', () => {
    expect(parseColor('rgb(1, 2, 3)')).toEqual({ r: 1, g: 2, b: 3, a: 1 });
    expect(parseColor('rgba(1, 2, 3, 0.5)')).toEqual({ r: 1, g: 2, b: 3, a: 0.5 });
    expect(() => parseColor('banana')).toThrow();
  });

  test('sameRow', () => {
    const r = (x: number, y: number) => ({ x, y, width: 100, height: 50 });
    expect(sameRow(r(0, 0), r(110, 1))).toBe(true);
    expect(sameRow(r(0, 0), r(0, 60))).toBe(false);
    expect(sameRow(r(110, 0), r(0, 0))).toBe(false);
  });
});
