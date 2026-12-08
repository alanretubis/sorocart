import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { runPilot } from '../../scripts/gaian-qr-pilot.mjs';

const sandboxUrl = 'https://sandbox.gaian.network';

async function runScenario(t, fixture, scenario = {}) {
  const fixtureDir = mkdtempSync(join(tmpdir(), 'gaian-pilot-'));
  const fixturePath = join(fixtureDir, 'fixtures.json');
  t.after(() => rmSync(fixtureDir, { recursive: true }));
  writeFileSync(fixturePath, JSON.stringify([fixture]));
  const log = t.mock.method(console, 'log', () => {});
  const table = t.mock.method(console, 'table', () => {});
  const calls = [];
  const fetch = t.mock.method(globalThis, 'fetch', async (url, options) => {
    const { origin, pathname } = new URL(url);
    if (origin !== sandboxUrl) throw new Error('Unexpected host');
    const payload = options.body && JSON.parse(options.body);
    const isFixture = payload?.qrString === fixture.qrString;
    if (isFixture) {
      calls.push({ path: pathname, country: payload.country, network: payload.network, registered: Boolean(payload.userId) });
    }
    const rate = { country: fixture.country, fiatCurrency: 'PHP', settlementCurrency: 'USDC', ...scenario.rate };
    let data;
    switch (pathname) {
      case '/api/v2/exchange-rate':
        data = { rates: [rate] };
        break;
      case '/api/v2/users/test-payer':
        data = { kycStatus: 'APPROVED' };
        break;
      case '/api/v2/users/test-payer/markets':
        data = { markets: { [fixture.country]: { status: scenario.marketStatus ?? 'APPROVED' } } };
        break;
      case '/api/v2/parseQr':
        data = isFixture ? {
          isValid: true, country: fixture.country, currency: rate.fiatCurrency,
          beneficiaryName: 'private-recipient', accountNumber: 'private-account',
          ...(payload.userId && scenario.registeredQr),
        } : { isValid: true, country: 'VN', currency: 'VND' };
        break;
      case '/api/v2/quote':
        data = { fiatAmount: payload.amount, fiatCurrency: rate.fiatCurrency, chainId: 148, settlementCurrency: 'USDC' };
        break;
      default:
        throw new Error('Unexpected endpoint');
    }
    return Response.json({ success: true, data });
  });
  try {
    const status = await runPilot({
      GAIAN_API_KEY: 'offline-key', GAIAN_API_SECRET: 'offline-secret',
      GAIAN_TEST_USER_ID: 'test-payer', GAIAN_TEST_STELLAR_ADDRESS: `G${'A'.repeat(55)}`,
    }, fixturePath);
    const [rows] = table.mock.calls[0].arguments;
    assert.doesNotMatch(JSON.stringify([rows, log.mock.calls.map((call) => call.arguments)]), /private-recipient|private-account|test-payer/);
    return { status, rows, calls };
  } finally {
    fetch.mock.restore();
    table.mock.restore();
    log.mock.restore();
  }
}

const ph = { label: 'sandbox QR Ph', country: 'PH', qrString: 'offline-ph-qr', amount: 250 };

test('quotes a valid Philippine QR after auto-detecting the country', async (t) => {
  const { status, rows, calls } = await runScenario(t, ph);
  assert.equal(status, 0);
  assert.equal(rows.find((row) => row.country === 'PH' && row.mode === 'registered').quote, 'Verified');
  assert.deepEqual(calls, [
    { path: '/api/v2/parseQr', country: undefined, network: undefined, registered: false },
    { path: '/api/v2/parseQr', country: undefined, network: undefined, registered: true },
    { path: '/api/v2/quote', country: 'PH', network: undefined, registered: true },
  ]);
});

test('includes the parse country hint and keeps Peru’s network', async (t) => {
  for (const [country, fiatCurrency, network] of [['BR', 'BRL'], ['AR', 'ARS'], ['PE', 'PEN', 'PLIN'], ['PE', 'PEN', 'YAPE']]) {
    const fixture = { ...ph, label: 'sandbox QR', country, network };
    const { status, calls } = await runScenario(t, fixture, { rate: { fiatCurrency } });
    assert.equal(status, 0);
    assert.deepEqual(calls.map((call) => call.country), [country, country, country]);
    assert.deepEqual(calls.map((call) => call.network), [network, network, network]);
  }
});

for (const [registeredQr, error] of [
  [{ country: 'VN' }, 'QR country mismatch'],
  [{ currency: 'USD' }, 'QR currency mismatch'],
  [{ amount: 500 }, 'Fixed QR amount mismatch'],
  [{ amount: '250' }, 'Invalid QR amount'],
]) {
  test(`${error} stops a quote`, async (t) => {
    const { status, rows, calls } = await runScenario(t, ph, { registeredQr });
    assert.equal(status, 1);
    assert.equal(rows.find((row) => row.country === 'PH' && row.mode === 'registered').error, error);
    assert.equal(calls.some((call) => call.path === '/api/v2/quote'), false);
  });
}

test('skips quotes while market access is pending or only a non-USDC rate is available', async (t) => {
  for (const scenario of [{ marketStatus: 'PENDING' }, { rate: { settlementCurrency: 'USDT' } }]) {
    const { status, rows, calls } = await runScenario(t, ph, scenario);
    assert.equal(status, 0);
    assert.match(rows.find((row) => row.country === 'PH' && row.mode === 'registered').quote, /^Skipped/);
    assert.equal(calls.some((call) => call.path === '/api/v2/quote'), false);
  }
});
