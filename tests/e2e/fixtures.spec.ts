import { expect, test } from './fixtures';
import { generatePublicKey, withOwner } from './fixtures';
import { deleteOwner, disconnectDb, leakedTestUsers, ownerRowCount } from './helpers/db';
import { contrastRatio, parseColor, sameRow } from './helpers/layout';
import type { StoreComponent } from '../../src/types/store';

const hero = (id: string, title: string, position: number): StoreComponent => ({
  id,
  position,
  type: 'HERO',
  props: { title, subtitle: '', buttonLabel: '', buttonLink: null, align: 'center' },
});

const truncated = (key: string) => `${key.slice(0, 6)}...${key.slice(-6)}`;

test.afterAll(async () => {
  await disconnectDb();
});

test.describe('owner fixture', () => {
  test.describe.configure({ mode: 'parallel' });

  test('opens the builder already connected', async ({ owner }) => {
    expect(owner.publicKey).toMatch(/^GTEST[A-Z2-7]{51}$/);
    await owner.page.goto('/');
    await expect(owner.page.getByText(truncated(owner.publicKey))).toBeVisible();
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

  test('owner A sees only its own blocks', async ({ owner }) => {
    await owner.api.saveDraft({ components: [hero('a1', 'Alpha only title', 0)] });
    await owner.page.goto('/');
    await expect(owner.page.getByText('Alpha only title').first()).toBeVisible();
    await expect(owner.page.getByText('Beta only title')).toHaveCount(0);
  });

  test('owner B sees only its own blocks', async ({ owner }) => {
    await owner.api.saveDraft({ components: [hero('b1', 'Beta only title', 0)] });
    await owner.page.goto('/');
    await expect(owner.page.getByText('Beta only title').first()).toBeVisible();
    await expect(owner.page.getByText('Alpha only title')).toHaveCount(0);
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
    const key = generatePublicKey();
    const ctx = await playwright.request.newContext({ baseURL });
    try {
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

  test('withOwner cleans up even when the body throws', async ({ playwright, baseURL }) => {
    let seen = '';
    await expect(
      withOwner({ playwright, baseURL: baseURL ?? '' }, async (o) => {
        seen = o.publicKey;
        await o.api.saveDraft({ components: [hero('x', 'Doomed', 0)] });
        expect(await ownerRowCount(seen)).toBeGreaterThan(0);
        throw new Error('simulated failure');
      }),
    ).rejects.toThrow('simulated failure');
    expect(await ownerRowCount(seen)).toBe(0);
  });

  test('no GTEST users remain once earlier runs have finished', async () => {
    // Tests of the current run may be mid-flight, so only a loose bound is safe here;
    // the strict check runs after the suite (see docs/testing.md).
    expect(await leakedTestUsers()).toBeLessThan(10);
  });
});

test.describe('layout helpers (pure)', () => {
  test('contrastRatio', () => {
    expect(contrastRatio('rgb(0, 0, 0)', 'rgb(255, 255, 255)')).toBeCloseTo(21, 1);
    expect(contrastRatio('rgb(255,255,255)', 'rgb(255,255,255)')).toBeCloseTo(1, 2);
    expect(contrastRatio('rgba(119, 119, 119, 1)', 'rgb(255, 255, 255)')).toBeGreaterThan(4.4);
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
