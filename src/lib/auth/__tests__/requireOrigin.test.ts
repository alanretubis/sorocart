/** @jest-environment node */
import { requireOrigin } from '@/lib/auth/session';

const previous = process.env.NEXTAUTH_URL;
beforeEach(() => { process.env.NEXTAUTH_URL = 'https://shop.example'; });
afterAll(() => { if (previous === undefined) delete process.env.NEXTAUTH_URL; else process.env.NEXTAUTH_URL = previous; });

// As in a container: request.url has the address the server listens on.
const check = (headers: Record<string, string>) => () =>
  requireOrigin(new Request('http://0.0.0.0:3000/api/x', { method: 'POST', headers: { host: 'shop.example', origin: 'https://shop.example', ...headers } }));

test('a write from the app to its public address passes, whatever address the server listens on', () => {
  expect(check({})).not.toThrow();
  expect(check({ host: 'SHOP.example:443', 'sec-fetch-site': 'same-origin' })).not.toThrow();
});

test.each([
  ['another site', { origin: 'https://evil.example' }],
  ['the same host without HTTPS', { origin: 'http://shop.example' }],
  ['a page with no origin', { origin: 'null' }],
  ['a request sent to another host', { host: 'evil.example' }],
  ['a request sent to another port', { host: 'shop.example:8443' }],
  ['a host that only starts like ours', { host: 'shop.example.evil.example' }],
  ['a host hidden behind a user name', { host: 'evil.example@shop.example.evil' }],
  ['a malformed host', { host: 'a b' }],
  ['a cross-site fetch', { 'sec-fetch-site': 'cross-site' }],
])('%s is refused', (_name, headers) => {
  expect(check(headers)).toThrow('Request origin is not allowed');
});

test('a missing origin is refused', () => {
  expect(() => requireOrigin(new Request('https://shop.example/api/x', { method: 'POST' }))).toThrow();
});
