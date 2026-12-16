/** @jest-environment node */
import { googleConfig } from '@/lib/shopper/googleConfig';
import { safeReturnPath } from '@/lib/shopper/returnPath';
import { pkceChallenge, validateGoogleClaims } from '@/lib/shopper/idToken';

const KEY = 'cedar-goods';
const home = `/s/${KEY}`;

describe('safeReturnPath', () => {
  test('keeps same-store paths', () => {
    expect(safeReturnPath(home, KEY)).toBe(home);
    expect(safeReturnPath(`${home}/about-us`, KEY)).toBe(`${home}/about-us`);
    expect(safeReturnPath(`${home}/products/page.2`, KEY)).toBe(`${home}/products/page.2`);
  });
  test.each([
    ['absolute URL', `https://evil.com${home}`],
    ['protocol-relative', '//evil.com'],
    ['backslash', `${home}\\evil`],
    ['dot-dot', `${home}/../x`],
    ['double slash', `${home}//x`],
    ['query', `${home}?a=1`],
    ['fragment', `${home}#x`],
    ['other store', '/s/pine-shop'],
    ['the old wallet address', '/store/GABC'],
    ['prefix of another store', `${home}X`],
    ['over length', `${home}/${'a'.repeat(200)}`],
    ['not a string', 42],
    ['empty', ''],
  ])('falls back to the store home for %s', (_name, input) => {
    expect(safeReturnPath(input, KEY)).toBe(home);
  });
});

describe('pkceChallenge', () => {
  test('matches the RFC 7636 example', () => {
    expect(pkceChallenge('dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk')).toBe('E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM');
  });
});

describe('validateGoogleClaims', () => {
  const now = new Date('2026-11-17T00:00:00Z');
  const expected = { audience: 'client', issuers: ['https://accounts.google.com', 'accounts.google.com'], nonce: 'n1', now };
  const good = { iss: 'https://accounts.google.com', aud: 'client', sub: 'sub-1', email: 'a@b.co', email_verified: true, name: 'Ann', nonce: 'n1', exp: Math.floor(now.getTime() / 1000) + 600 };
  const bad = (patch: Record<string, unknown>) => () => validateGoogleClaims({ ...good, ...patch }, expected);

  test('accepts a good token', () => {
    expect(validateGoogleClaims(good, expected)).toEqual({ sub: 'sub-1', email: 'a@b.co', name: 'Ann' });
  });
  test('accepts aud as an array and the bare issuer form', () => {
    expect(() => validateGoogleClaims({ ...good, aud: ['x', 'client'], iss: 'accounts.google.com' }, expected)).not.toThrow();
  });
  test('trims and truncates the name to 100 characters, and allows no name', () => {
    expect(validateGoogleClaims({ ...good, name: `  ${'x'.repeat(300)}  ` }, expected).name).toBe('x'.repeat(100));
    expect(validateGoogleClaims({ ...good, name: undefined }, expected).name).toBeNull();
  });
  test.each([
    ['wrong audience', { aud: 'other' }],
    ['audience array without ours', { aud: ['x', 'y'] }],
    ['wrong issuer', { iss: 'https://evil.example' }],
    ['wrong nonce', { nonce: 'n2' }],
    ['missing nonce', { nonce: undefined }],
    ['expired', { exp: Math.floor(now.getTime() / 1000) - 1 }],
    ['non-numeric exp', { exp: 'soon' }],
    ['unverified email', { email_verified: false }],
    ['email_verified as string', { email_verified: 'true' }],
    ['missing email_verified', { email_verified: undefined }],
    ['missing sub', { sub: undefined }],
    ['empty sub', { sub: '' }],
    ['over-long sub', { sub: 's'.repeat(256) }],
    ['invalid email', { email: 'not-an-email' }],
    ['over-long email', { email: `${'a'.repeat(250)}@b.co` }],
  ])('rejects %s', (_name, patch) => {
    expect(bad(patch)).toThrow('Google sign-in failed');
  });
  test('rejects a non-object', () => {
    expect(() => validateGoogleClaims('x', expected)).toThrow('Google sign-in failed');
    expect(() => validateGoogleClaims(null, expected)).toThrow('Google sign-in failed');
  });
});

describe('googleConfig', () => {
  const saved = { ...process.env };
  afterEach(() => { process.env = { ...saved }; });
  const set = (extra: Record<string, string | undefined> = {}) => {
    Object.assign(process.env, { NEXTAUTH_URL: 'http://localhost:3000', GOOGLE_CLIENT_ID: 'id', GOOGLE_CLIENT_SECRET: 'secret' }, extra);
  };

  test('throws a 503 when the id or secret is missing', () => {
    set({ GOOGLE_CLIENT_SECRET: undefined });
    delete process.env.GOOGLE_CLIENT_SECRET;
    expect(() => googleConfig()).toThrow("Shopper sign-in isn't set up for this site.");
  });
  test('uses Google defaults and the fixed callback address', () => {
    set();
    const c = googleConfig();
    expect(c.authUrl).toBe('https://accounts.google.com/o/oauth2/v2/auth');
    expect(c.tokenUrl).toBe('https://oauth2.googleapis.com/token');
    expect(c.issuers).toEqual(['https://accounts.google.com', 'accounts.google.com']);
    expect(c.redirectUri).toBe('http://localhost:3000/api/shopper/auth/google/callback');
  });
  test('honours endpoint overrides outside production', () => {
    set({ NODE_ENV: 'test', GOOGLE_AUTH_URL: 'http://localhost:3101/authorize', GOOGLE_TOKEN_URL: 'http://localhost:3101/token', GOOGLE_ISSUER: 'http://localhost:3101' });
    const c = googleConfig();
    expect([c.authUrl, c.tokenUrl, c.issuers]).toEqual(['http://localhost:3101/authorize', 'http://localhost:3101/token', ['http://localhost:3101']]);
  });
  test('honours endpoint overrides on a loopback origin even for a production build (browser tests run one)', () => {
    set({ NODE_ENV: 'production', NEXTAUTH_URL: 'http://localhost:3100', GOOGLE_AUTH_URL: 'http://localhost:3101/authorize', GOOGLE_TOKEN_URL: 'http://localhost:3101/token', GOOGLE_ISSUER: 'http://localhost:3101' });
    expect(googleConfig().authUrl).toBe('http://localhost:3101/authorize');
  });
  test('ignores endpoint overrides on a deployed origin, whatever NODE_ENV says', () => {
    set({ NODE_ENV: 'development', NEXTAUTH_URL: 'https://shop.example', GOOGLE_AUTH_URL: 'http://localhost:3101/authorize' });
    expect(googleConfig().authUrl).toBe('https://accounts.google.com/o/oauth2/v2/auth');
  });
  test('ignores endpoint overrides in production', () => {
    set({ NODE_ENV: 'production', NEXTAUTH_URL: 'https://shop.example', GOOGLE_AUTH_URL: 'http://localhost:3101/authorize', GOOGLE_TOKEN_URL: 'http://localhost:3101/token', GOOGLE_ISSUER: 'http://localhost:3101' });
    const c = googleConfig();
    expect(c.authUrl).toBe('https://accounts.google.com/o/oauth2/v2/auth');
    expect(c.tokenUrl).toBe('https://oauth2.googleapis.com/token');
    expect(c.issuers).toContain('https://accounts.google.com');
  });
});
