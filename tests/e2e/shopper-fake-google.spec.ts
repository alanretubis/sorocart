import { test, expect } from '@playwright/test';
import { createHash } from 'node:crypto';
import { fakeGoogle, FAKE_GOOGLE_URL } from './helpers/fakeGoogle';

// The fake stands in for Google in browser tests. These specs check the fake itself, with no app involved.
const verifier = 'v'.repeat(43);
const challenge = createHash('sha256').update(verifier).digest('base64url');
const claimsOf = (idToken: string) => JSON.parse(Buffer.from(idToken.split('.')[1], 'base64url').toString('utf8'));

test('the fake issues a code, then a token whose claims follow setIdentity and the request', async ({ request }) => {
  await fakeGoogle.setMode(request, 'normal');
  await fakeGoogle.setIdentity(request, { sub: 'sub-42', email: 'sam@example.com', name: 'Sam' });
  const authorize = await request.get(`${FAKE_GOOGLE_URL}/authorize`, {
    params: { client_id: 'test-client', redirect_uri: 'http://localhost:9/cb', state: 's1', nonce: 'n1', code_challenge: challenge, code_challenge_method: 'S256' },
    maxRedirects: 0,
  });
  expect(authorize.status()).toBe(302);
  const back = new URL(authorize.headers()['location']);
  expect(back.origin + back.pathname).toBe('http://localhost:9/cb');
  expect(back.searchParams.get('state')).toBe('s1');
  const code = back.searchParams.get('code')!;

  const token = await request.post(`${FAKE_GOOGLE_URL}/token`, {
    form: { code, client_id: 'test-client', client_secret: 'test-secret', grant_type: 'authorization_code', code_verifier: verifier, redirect_uri: 'http://localhost:9/cb' },
  });
  expect(token.status()).toBe(200);
  expect(claimsOf((await token.json()).id_token)).toMatchObject({
    iss: 'http://localhost:3101', aud: 'test-client', sub: 'sub-42', email: 'sam@example.com', email_verified: true, name: 'Sam', nonce: 'n1',
  });
  // A code works once.
  const again = await request.post(`${FAKE_GOOGLE_URL}/token`, { form: { code, client_id: 'test-client', code_verifier: verifier } });
  expect(again.status()).toBe(400);
});

test('the fake rejects a wrong PKCE verifier', async ({ request }) => {
  const authorize = await request.get(`${FAKE_GOOGLE_URL}/authorize`, {
    params: { client_id: 'test-client', redirect_uri: 'http://localhost:9/cb', state: 's', nonce: 'n', code_challenge: challenge, code_challenge_method: 'S256' }, maxRedirects: 0,
  });
  const code = new URL(authorize.headers()['location']).searchParams.get('code')!;
  const token = await request.post(`${FAKE_GOOGLE_URL}/token`, { form: { code, client_id: 'test-client', client_secret: 'test-secret', code_verifier: 'w'.repeat(43) } });
  expect(token.status()).toBe(400);
});

test('deny mode redirects with access_denied and no code', async ({ request }) => {
  await fakeGoogle.setMode(request, 'deny');
  try {
    const authorize = await request.get(`${FAKE_GOOGLE_URL}/authorize`, {
      params: { client_id: 'test-client', redirect_uri: 'http://localhost:9/cb', state: 's2', nonce: 'n', code_challenge: challenge, code_challenge_method: 'S256' }, maxRedirects: 0,
    });
    const back = new URL(authorize.headers()['location']);
    expect(back.searchParams.get('error')).toBe('access_denied');
    expect(back.searchParams.get('state')).toBe('s2');
    expect(back.searchParams.has('code')).toBe(false);
  } finally {
    await fakeGoogle.setMode(request, 'normal');
  }
});
