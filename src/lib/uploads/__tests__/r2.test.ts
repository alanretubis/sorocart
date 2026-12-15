/** @jest-environment node */
import { presign, r2Config } from '@/lib/uploads/r2';

const ENV = { R2_ACCOUNT_ID: 'acc', R2_ACCESS_KEY_ID: 'id', R2_SECRET_ACCESS_KEY: 'secret', R2_BUCKET: 'pics', R2_PUBLIC_URL: 'https://pub.example/' };

test('uploads stay off until every setting is there, and a test endpoint must be local', () => {
  for (const key of Object.keys(ENV)) expect(r2Config({ ...ENV, [key]: '' })).toBeNull();
  expect(r2Config(ENV)).toMatchObject({ endpoint: 'https://acc.r2.cloudflarestorage.com', publicUrl: 'https://pub.example' });
  expect(r2Config({ ...ENV, R2_TEST_ENDPOINT: 'http://localhost:3104' })?.endpoint).toBe('http://localhost:3104');
  expect(r2Config({ ...ENV, R2_TEST_ENDPOINT: 'http://evil.example:80' })?.endpoint).toBe('https://acc.r2.cloudflarestorage.com');
});

test('the signature covers the method, the object, the type, the length and the expiry', () => {
  const config = r2Config(ENV)!;
  const base = { method: 'PUT' as const, key: 'stores/s1/a.png', seconds: 300, now: new Date('2026-12-16T00:00:00Z'), headers: { 'content-type': 'image/png', 'content-length': '10' } };
  const signature = (url: string) => new URL(url).searchParams.get('X-Amz-Signature');
  const url = new URL(presign(config, base));
  expect(url.pathname).toBe('/pics/stores/s1/a.png');
  expect(url.searchParams.get('X-Amz-SignedHeaders')).toBe('content-length;content-type;host');
  expect(url.searchParams.get('X-Amz-Expires')).toBe('300');
  expect(url.href).not.toContain('secret');
  const others = [
    { ...base, method: 'DELETE' as const }, { ...base, key: 'stores/s2/a.png' }, { ...base, seconds: 301 },
    { ...base, headers: { ...base.headers, 'content-type': 'image/gif' } }, { ...base, headers: { ...base.headers, 'content-length': '11' } },
  ].map((o) => signature(presign(config, o)));
  expect(new Set([signature(url.href), ...others]).size).toBe(6);
});
