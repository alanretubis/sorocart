import { createHmac, randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';

const sandbox = 'https://sandbox.gaian.network';
const coverage = ['PH', 'VN', 'BR', 'AR', 'PE:YAPE', 'PE:PLIN', 'TH', 'ID', 'CO'];
const countryRequiredForParse = new Set(['BR', 'AR', 'PE', 'BO']);
const vietQr = {
  label: 'Gaian VietQR sample',
  country: 'VN',
  amount: 250000,
  qrString: '00020101021238600010A00000072701300006970407011697040000000000180208QRIBFTTA53037045802VN63047A5B',
};

function isCountry(value) {
  return typeof value === 'string' && /^[A-Z]{2}$/.test(value);
}

function qrMismatch(qr, country, currency, amount) {
  if (qr.isValid !== true) return 'Invalid QR';
  if (qr.country !== country) return 'QR country mismatch';
  if (currency && qr.currency !== currency) return 'QR currency mismatch';
  if (qr.amount != null && (!Number.isFinite(qr.amount) || qr.amount < 0)) return 'Invalid QR amount';
  if (qr.amount > 0 && amount !== undefined && qr.amount !== amount) return 'Fixed QR amount mismatch';
}

async function readFixtures(path) {
  if (!path) return [vietQr];
  const parsed = JSON.parse(await readFile(path, 'utf8'));
  if (!Array.isArray(parsed) || parsed.some((row) =>
    !row || typeof row.label !== 'string' || !row.label.trim() || !isCountry(row.country) ||
    typeof row.qrString !== 'string' || !row.qrString.trim() ||
    (row.amount !== undefined && (!Number.isFinite(row.amount) || row.amount <= 0)) ||
    (row.country === 'PE' ? !['YAPE', 'PLIN'].includes(row.network) : row.network !== undefined)
  )) throw new Error('Expected an array of labeled QR fixtures with country and qrString. Peru also requires network (YAPE or PLIN).');
  return [vietQr, ...parsed];
}

function client(apiKey, secret) {
  return async (path, payload) => {
    const method = payload ? 'POST' : 'GET';
    const body = payload ? JSON.stringify(Object.fromEntries(Object.keys(payload).sort().map((key) => [key, payload[key]]))) : '';
    const timestamp = String(Math.floor(Date.now() / 1000));
    const signature = createHmac('sha256', secret).update(apiKey + method + path + body + timestamp).digest('base64').replace(/\+/g, '-').replace(/\//g, '_'); // Gaian needs the padding
    const response = await fetch(sandbox + path, {
      method, body: payload ? body : undefined, redirect: 'error', signal: AbortSignal.timeout(15_000),
      headers: {
        'X-Gaian-Key': apiKey, 'X-Gaian-Signature': signature, 'X-Gaian-Timestamp': timestamp, 'X-Request-ID': randomUUID(),
        ...(payload && { 'Content-Type': 'application/json' }),
      },
    });
    const result = await response.json().catch(() => null);
    if (!response.ok || result?.success === false || !result?.data) {
      const code = result?.error?.code;
      const suffix = typeof code === 'string' && /^[A-Z_]{1,64}$/.test(code) ? ' ' + code : '';
      throw new Error('Gaian response HTTP ' + response.status + suffix);
    }
    return result.data;
  };
}

export async function runPilot(env, fixturePath) {
  const { GAIAN_API_KEY: apiKey, GAIAN_API_SECRET: secret, GAIAN_TEST_USER_ID: userId, GAIAN_TEST_STELLAR_ADDRESS: fromAddress } = env;
  if (!apiKey || !secret) throw new Error('Set GAIAN_API_KEY and GAIAN_API_SECRET for a sandbox tenant.');
  if (fromAddress && (!userId || !/^G[A-Z2-7]{55}$/.test(fromAddress))) {
    throw new Error('Stellar quote checks require a sandbox payer ID and a public Stellar address.');
  }
  let fixtures;
  try {
    fixtures = await readFixtures(fixturePath);
  } catch {
    throw new Error('Could not load QR fixtures. See the fixture schema in docs/gaian-sandbox.md.');
  }

  const request = client(apiKey, secret);
  const { rates } = await request('/api/v2/exchange-rate');
  if (!Array.isArray(rates)) throw new Error('Unexpected Gaian exchange-rate response.');
  const marketCurrencies = new Map(rates.filter((rate) => isCountry(rate?.country) &&
    rate.settlementCurrency === 'USDC' && typeof rate.fiatCurrency === 'string' && /^[A-Z]{3}$/.test(rate.fiatCurrency)
  ).map((rate) => [rate.country, rate.fiatCurrency]));
  console.log('Sandbox markets with USDC rates:', [...marketCurrencies.keys()].sort().join(', ') || 'none');
  const covered = new Set(fixtures.map(({ country, network }) => network ? country + ':' + network : country));
  console.log('Documented routes missing fixtures:', coverage.filter((route) => !covered.has(route)).join(', ') || 'none');
  console.log('Sandbox markets missing fixtures:', [...marketCurrencies.keys()].sort()
    .filter((country) => !fixtures.some((fixture) => fixture.country === country)).join(', ') || 'none');

  let identity;
  let eligibility;
  if (userId) {
    const userPath = '/api/v2/users/' + encodeURIComponent(userId);
    identity = (await request(userPath)).kycStatus;
    eligibility = (await request(userPath + '/markets')).markets;
  }

  const results = [];
  for (const { label, country, network, qrString, amount } of fixtures) {
    const payload = { qrString, ...(countryRequiredForParse.has(country) && { country }), ...(network && { network }) };
    const currency = marketCurrencies.get(country);
    const entry = { fixture: label, country, network, rateAvailable: Boolean(currency), identity, marketStatus: eligibility?.[country]?.status };
    for (const [mode, payer] of [['anonymous', undefined], ['registered', userId]]) {
      if (mode === 'registered' && !payer) continue;
      try {
        const qr = await request('/api/v2/parseQr', { ...payload, ...(payer && { userId: payer }) });
        const error = qrMismatch(qr, country, currency, amount);
        entry[mode] = {
          parsed: !error,
          provider: qr.qrProvider,
          currency: qr.currency,
          recipientNameAvailable: Boolean(qr.beneficiaryName),
          ...(error && { error }),
        };
      } catch (error) {
        entry[mode] = { parsed: false, error: error.message };
      }
    }
    if (fromAddress) {
      const approved = identity === 'APPROVED' && entry.marketStatus === 'APPROVED';
      if (!approved || !entry.rateAvailable || !entry.registered?.parsed || !amount) {
        entry.quote = 'Skipped (requires approved payer, rate, valid QR and fixture amount)';
      } else {
        try {
          const quote = await request('/api/v2/quote', {
            ...payload, country, userId, fromAddress, amount, chainId: 148, settlementCurrency: 'USDC',
          });
          entry.quote = quote.fiatCurrency === currency &&
            quote.fiatAmount === amount && quote.chainId === 148 && quote.settlementCurrency === 'USDC'
            ? 'Verified' : 'Unexpected quote';
        } catch (error) {
          entry.quote = error.message;
        }
      }
    }
    results.push(entry);
  }
  console.table(results.flatMap(({ anonymous, registered, quote, ...entry }) => [
    { ...entry, mode: 'anonymous', ...anonymous },
    ...(registered ? [{ ...entry, mode: 'registered', ...registered, quote }] : []),
  ]));
  return Number(results.some(({ anonymous, registered, quote }) =>
    !anonymous.parsed || registered?.parsed === false || (quote && quote !== 'Verified' && !quote.startsWith('Skipped'))
  ));
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    process.exitCode = await runPilot(process.env, process.argv[2]);
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
