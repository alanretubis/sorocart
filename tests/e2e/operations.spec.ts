import { randomUUID } from 'node:crypto';
import { expect, test } from './fixtures';
import { hero, ordered } from './helpers/blocks';
import { storefrontUrl } from './helpers/store';

// The browser tests share one address, so limits count only requests that name a test client (src/lib/rateLimit.ts).
const client = () => ({ 'x-sorocart-test-client': randomUUID() });

test('the health check answers without a sign-in and is never cached', async ({ request }) => {
  const res = await request.get('/api/health');
  expect(res.status()).toBe(200);
  expect(await res.json()).toEqual({ status: 'ok', database: 'ok' });
  expect(res.headers()['cache-control']).toContain('no-store');
  expect((await request.head('/api/health')).status()).toBe(200);
});

test('every API answer carries its request id', async ({ request }) => {
  const ids = await Promise.all([1, 2].map(async () => (await request.get('/api/auth/session')).headers()['x-request-id']));
  expect(ids[0]).toMatch(/^[0-9a-f-]{36}$/);
  expect(ids[1]).not.toBe(ids[0]);
});

test('sign-in codes and checkout are limited for one caller and not for another', async ({ owner }) => {
  for (const [path, limit] of [['/api/auth/email/start', 20], ['/api/shopper/checkout', 20]] as const) {
    const headers = client();
    // Empty requests: refused as invalid, but still counted.
    const send = (h: Record<string, string>) => owner.api.request.post(path, { headers: h, data: {} });
    const statuses = await Promise.all(Array.from({ length: limit }, async () => (await send(headers)).status()));
    expect(statuses, path).not.toContain(429);
    const refused = await send(headers);
    expect(refused.status(), path).toBe(429);
    expect(Number(refused.headers()['retry-after'])).toBeGreaterThan(0);
    expect((await send(client())).status(), path).not.toBe(429);
  }
});

test('a visitor over the limit is told to wait, on the newsletter and contact forms', async ({ owner }) => {
  const { page, api } = owner;
  await api.saveDraft({ components: ordered([
    hero('h', 'Busy store'),
    { id: 'n', position: 0, type: 'NEWSLETTER', props: { heading: 'News', intro: '', buttonLabel: 'Subscribe', successMessage: 'Thanks' } },
    { id: 'c', position: 0, type: 'CONTACT_FORM', props: { heading: 'Write to us', intro: '' } },
  ]) });
  await api.publish();
  const headers = client();
  await Promise.all([
    ...Array.from({ length: 10 }, () => api.request.post('/api/store/newsletter', { headers, data: {} })),
    ...Array.from({ length: 5 }, () => api.request.post('/api/store/contact', { headers, data: {} })),
  ]);
  await page.setExtraHTTPHeaders(headers);
  await page.goto(await storefrontUrl(api));
  await page.getByLabel('Email address').fill('ada@example.com');
  await page.getByRole('button', { name: 'Subscribe' }).click();
  await expect(page.getByText('Too many sign-ups from here. Please wait a few minutes and try again.')).toBeVisible();

  await page.getByLabel('Name', { exact: true }).fill('Ada');
  await page.getByLabel('Email', { exact: true }).fill('ada@example.com');
  await page.getByLabel('Message', { exact: true }).fill('Hello');
  await page.getByRole('button', { name: 'Send Message' }).click();
  await expect(page.getByText('Too many requests. Please wait a few minutes and try again.')).toBeVisible();
});
