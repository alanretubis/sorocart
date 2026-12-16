/** @jest-environment node */
import { GET } from '../route';
import { readRates } from '@/lib/stellar/reflector';

jest.mock('@/lib/stellar/reflector', () => ({ readRates: jest.fn() }));
const get = () => GET(new Request('http://localhost/api/rates'));

test('answers the rates and lets a shared cache keep them for a few minutes', async () => {
  const rates = { assets: { XLM: 0.1 }, currencies: { EUR: 1.07 } };
  jest.mocked(readRates).mockResolvedValue(rates);
  const response = await get();
  expect(await response.json()).toEqual({ rates });
  expect(response.headers.get('Cache-Control')).toContain('s-maxage=300');
  expect(response.headers.get('Vary')).toBeNull();
});

test('a failure is an empty answer that is not kept', async () => {
  jest.mocked(readRates).mockResolvedValue(null);
  const response = await get();
  expect(response.status).toBe(200);
  expect(await response.json()).toEqual({ rates: null });
  expect(response.headers.get('Cache-Control')).toContain('no-store');
});
