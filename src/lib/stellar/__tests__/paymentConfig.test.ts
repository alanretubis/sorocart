/** @jest-environment node */
import { Keypair } from '@stellar/stellar-sdk';
import { horizonBaseUrl, NETWORK_PASSPHRASE, paymentsEnabled, usdcIssuer } from '@/lib/stellar/paymentConfig';

const saved = { ...process.env };
afterEach(() => { process.env = { ...saved }; });
const env = (extra: Record<string, string | undefined>) => {
  Object.assign(process.env, { NEXTAUTH_URL: 'http://localhost:3000', NEXT_PUBLIC_STELLAR_NETWORK: 'testnet' }, extra);
  for (const [k, v] of Object.entries(extra)) if (v === undefined) delete process.env[k];
};
const ISSUER = Keypair.random().publicKey();

test('the network passphrase is the Testnet one', () => {
  expect(NETWORK_PASSPHRASE).toBe('Test SDF Network ; September 2015');
});

describe('paymentsEnabled', () => {
  test('is true only on testnet (and testnet is the default)', () => {
    env({});
    expect(paymentsEnabled()).toBe(true);
    env({ NEXT_PUBLIC_STELLAR_NETWORK: undefined });
    expect(paymentsEnabled()).toBe(true);
    env({ NEXT_PUBLIC_STELLAR_NETWORK: 'mainnet' });
    expect(paymentsEnabled()).toBe(false);
    env({ NEXT_PUBLIC_STELLAR_NETWORK: 'public' });
    expect(paymentsEnabled()).toBe(false);
  });
});

describe('horizonBaseUrl', () => {
  test('defaults to the Testnet Horizon', () => {
    env({ STELLAR_HORIZON_URL: undefined });
    expect(horizonBaseUrl()).toBe('https://horizon-testnet.stellar.org');
  });
  test('uses an https URL and removes trailing slashes', () => {
    env({ STELLAR_HORIZON_URL: 'https://horizon.example.org//' });
    expect(horizonBaseUrl()).toBe('https://horizon.example.org');
  });
  test('uses an http URL only when the app origin is loopback', () => {
    env({ STELLAR_HORIZON_URL: 'http://localhost:3102' });
    expect(horizonBaseUrl()).toBe('http://localhost:3102');
    env({ NEXTAUTH_URL: 'https://shop.example', STELLAR_HORIZON_URL: 'http://localhost:3102' });
    expect(horizonBaseUrl()).toBe('https://horizon-testnet.stellar.org');
  });
  test('ignores a value that is not a URL', () => {
    env({ STELLAR_HORIZON_URL: 'not a url' });
    expect(horizonBaseUrl()).toBe('https://horizon-testnet.stellar.org');
  });
});

describe('usdcIssuer', () => {
  test('returns a valid public key', () => {
    env({ STELLAR_USDC_ISSUER: ISSUER });
    expect(usdcIssuer()).toBe(ISSUER);
  });
  test.each([[undefined], [''], ['  '], ['not-a-key'], [ISSUER.toLowerCase()], [Keypair.random().secret()]])('returns null for %p', (value) => {
    env({ STELLAR_USDC_ISSUER: value });
    expect(usdcIssuer()).toBeNull();
  });
});
