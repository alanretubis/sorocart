import { expect, test } from './fixtures';
import { hero } from './helpers/blocks';
import { expectWorkerControl } from './helpers/pwa';

test('the manifest exposes install icons and the offline app shell', async ({ browser, baseURL }) => {
  const context = await browser.newContext({ baseURL, serviceWorkers: 'allow' });
  try {
    const page = await context.newPage();
    await page.goto('/manifest.json');
    await page.evaluate(async () => { await caches.open('sorocart-public-pages-retired'); });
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
  const path = `/store/${owner.publicKey}`;
  const data = `/api/store/published?publicKey=${owner.publicKey}&offline=1`;
  const products = `/api/store/products?publicKey=${owner.publicKey}&offline=1`;
  await owner.api.saveDraft({ components: [hero('saved', 'Published offline storefront')] });
  await owner.api.publish();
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
    await page.getByRole('link', { name: /^Store …/ }).click();
    await expect(page.getByRole('heading', { name: 'Published offline storefront' })).toBeVisible();
    await expect(page.getByRole('status')).toContainText('Showing the saved storefront.');
    await expect(page.getByText('Unpublished draft content')).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Sign in with Google' })).toHaveCount(0);
    await expect(page.getByRole('link', { name: /^cart/i })).toHaveCount(0);

    const blocked = await page.evaluate(async (key) => {
      const urls = [
        `/api/store/layout?publicKey=${key}`,
        `/api/store/products?publicKey=${key}`,
        `/api/shopper/cart?store=${key}`,
      ];
      return Promise.all(urls.map((url) => fetch(url).then((response) => response.ok, () => false)));
    }, owner.publicKey);
    expect(blocked).toEqual([false, false, false]);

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
