import { expect, test } from './fixtures';
import { hero, ordered } from './helpers/blocks';
import { storefrontUrl } from './helpers/store';

// Map pictures show where a shopper lives, and the tile provider's terms forbid keeping them, so the
// service worker must leave these requests out of its caches.
test('map tiles are never cached by the service worker', async ({ owner, browser, baseURL }) => {
  const { api, publicKey } = owner;
  await api.saveDraft({ components: ordered([hero('h', 'Shop front')]) });
  await api.publish();
  const context = await browser.newContext({ baseURL, serviceWorkers: 'allow' });
  try {
    const page = await context.newPage();
    await page.goto(await storefrontUrl(api));
    await page.evaluate(async () => { await navigator.serviceWorker.register('/sw.js'); await navigator.serviceWorker.ready; });
    await page.reload();
    await expect.poll(() => page.evaluate(() => !!navigator.serviceWorker.controller)).toBe(true);
    const status = await page.evaluate(async () => (await fetch('http://localhost:3103/5/26/14.png', { mode: 'cors' })).status);
    expect(status).toBe(200);
    const cached = await page.evaluate(async () => {
      const keys = await Promise.all((await caches.keys()).map(async (name) => (await (await caches.open(name)).keys()).map((r) => r.url)));
      return keys.flat();
    });
    expect(cached.filter((u) => new URL(u).host === 'localhost:3103')).toEqual([]);
    await context.setOffline(true);
    const offline = await page.evaluate(async () => {
      try { return (await fetch('http://localhost:3103/5/26/14.png', { mode: 'cors' })).status; } catch { return 0; }
    });
    expect(offline).toBe(0);
  } finally { await context.setOffline(false); await context.close(); }
});
