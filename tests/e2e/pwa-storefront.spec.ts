import { expect, test } from './fixtures';
import { hero } from './helpers/blocks';
import { expectWorkerControl } from './helpers/pwa';
import { storefrontUrl } from './helpers/store';

test('the manifest exposes install icons and the offline app shell', async ({ browser, baseURL }) => {
  const context = await browser.newContext({ baseURL, serviceWorkers: 'allow' });
  try {
    const page = await context.newPage();
    await page.goto('/manifest.json');
    await page.evaluate(async () => {
      await caches.open('sorocart-public-pages-retired');
      // Saved before storefronts were keyed by handle: a wallet page and wallet-keyed data, beside current entries.
      const data = await caches.open('sorocart-public-data-v1');
      const wallet = `G${'A'.repeat(55)}`;
      await Promise.all([
        data.put(`/store/${wallet}`, new Response('old page')),
        data.put(`/api/store/published?publicKey=${wallet}&offline=1`, new Response('{}')),
        data.put('/api/store/published?store=kept-store&offline=1', new Response('{}')),
      ]);
      await (await caches.open('unrelated-cache')).put(`/store/${wallet}`, new Response('not ours'));
    });
    await page.goto('/');
    await expectWorkerControl(page);

    const manifest = await page.evaluate(async () => {
      const href = document.querySelector<HTMLLinkElement>('link[rel=manifest]')?.href;
      const { start_url, display, icons } = await (await fetch(href!)).json();
      const sizes = await Promise.all(icons.map(async ({ src }: { src: string }) => {
        const bitmap = await createImageBitmap(await (await fetch(src)).blob());
        return [bitmap.width, bitmap.height];
      }));
      return { start_url, display, sizes };
    });
    expect(manifest).toEqual({ start_url: '/', display: 'standalone', sizes: [[192, 192], [512, 512]] });
    await expect.poll(() => page.evaluate(() => caches.has('sorocart-public-pages-retired'))).toBe(false);
    await expect.poll(() => page.evaluate(async () => {
      const keys = (await (await caches.open('sorocart-public-data-v1')).keys()).map((request) => new URL(request.url).pathname + new URL(request.url).search);
      const other = (await (await caches.open('unrelated-cache')).keys()).length;
      return { keys, other };
    })).toEqual({ keys: ['/api/store/published?store=kept-store&offline=1'], other: 1 });

    await context.setOffline(true);
    await page.goto('/');
    await expect(page.getByRole('heading', { name: 'You’re offline' })).toBeVisible();
    await expect(page.getByText(/open a published storefront/i)).toBeVisible();
    const offlineIcon = await page.evaluate(async () => {
      const response = await fetch('/icons/icon-512x512.png');
      const bitmap = await createImageBitmap(await response.blob());
      return [bitmap.width, bitmap.height];
    });
    expect(offlineIcon).toEqual([512, 512]);
  } finally {
    await context.close();
  }
});

test('a first visit saves published content for read-only offline browsing', async ({ browser, baseURL, owner }) => {
  test.setTimeout(45_000);
  await owner.api.saveDraft({ components: [hero('saved', 'Published offline storefront')] });
  await owner.api.publish();
  const path = await storefrontUrl(owner.api);
  const handle = await owner.api.handle();
  const data = `/api/store/published?store=${handle}&offline=1`;
  const products = `/api/store/products?store=${handle}&offline=1`;
  await owner.api.saveDraft({ components: [hero('private', 'Unpublished draft content')] });

  const context = await browser.newContext({ baseURL, serviceWorkers: 'allow' });
  try {
    const page = await context.newPage();
    await page.goto(path);
    await expect(page.getByRole('heading', { name: 'Published offline storefront' })).toBeVisible();
    await expectWorkerControl(page);
    await expect.poll(async () => page.evaluate(async (urls) => {
      const entries = await Promise.all(urls.map((url) => caches.match(url)));
      return entries.every(Boolean);
    }, [path, data, products]), {
      message: 'the first visit saves the public page, published snapshot, and products',
      timeout: 10_000,
    }).toBe(true);

    await expect(page.getByRole('link', { name: /^cart/i })).toBeVisible();
    await context.setOffline(true);
    await page.goto('/');
    await expect(page.getByRole('link', { name: new RegExp(`\\b${handle}\\b`) })).toHaveAttribute('href', `/s/${handle}`);
    await page.getByRole('link', { name: new RegExp(`\\b${handle}\\b`) }).click();
    await expect(page.getByRole('heading', { name: 'Published offline storefront' })).toBeVisible();
    await expect(page.getByRole('status')).toContainText('Showing the saved storefront.');
    await expect(page.getByText('Unpublished draft content')).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Sign in with Google' })).toHaveCount(0);
    await expect(page.getByRole('link', { name: /^cart/i })).toHaveCount(0);

    const blocked = await page.evaluate(async (key) => {
      const urls = [
        `/api/store/layout?store=${key}`,
        `/api/store/products?store=${key}`,
        `/api/shopper/cart?store=${key}`,
        `/s/${key}/cart`,
        `/s/${key}/preview`,
      ];
      return Promise.all(urls.map((url) => fetch(url).then((response) => response.ok, () => false)));
    }, handle);
    expect(blocked).toEqual([false, false, false, false, false]);

    await context.setOffline(false);
    await owner.api.saveDraft({ components: [hero('fresh', 'Updated online storefront')] });
    await owner.api.publish();
    await page.reload();
    await expect(page.getByRole('heading', { name: 'Updated online storefront' })).toBeVisible();
    await expect(page.getByText('Showing the saved storefront.', { exact: false })).toHaveCount(0);
  } finally {
    await context.close();
  }
});
