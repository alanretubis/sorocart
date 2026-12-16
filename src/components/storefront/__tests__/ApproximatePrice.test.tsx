import { act, render, screen } from '@testing-library/react';
import { ApproximatePrice } from '../ApproximatePrice';

const originalFetch = global.fetch;
let fetched: jest.Mock;
const answers = (body: unknown) => { fetched = jest.fn(async () => ({ ok: true, json: async () => body })); global.fetch = fetched as unknown as typeof fetch; };
afterEach(() => { global.fetch = originalFetch; jest.restoreAllMocks(); });

// Each test starts an hour later, so it does not use rates an earlier one kept.
let clock = Date.now();
beforeEach(() => { clock += 3_600_000; jest.spyOn(Date, 'now').mockReturnValue(clock); });

test('shows about how much the price is, and asks for the rates once for the whole page', async () => {
  answers({ rates: { assets: { XLM: 0.115 }, currencies: {} } });
  render(<><ApproximatePrice amount="100" assetCode="XLM" /><ApproximatePrice amount="200" assetCode="XLM" /></>);
  expect(await screen.findByText('About $11.50')).toBeInTheDocument();
  expect(screen.getByText('About $23.00')).toBeInTheDocument();
  expect(fetched).toHaveBeenCalledTimes(1);
});

test('shows nothing without rates or when asking fails', async () => {
  answers({ rates: null });
  const first = render(<ApproximatePrice amount="100" assetCode="XLM" />);
  await act(async () => { await Promise.resolve(); });
  expect(first.container).toBeEmptyDOMElement();
  global.fetch = jest.fn(async () => { throw new Error('offline'); }) as unknown as typeof fetch;
  const second = render(<ApproximatePrice amount="100" assetCode="XLM" />);
  await act(async () => { await Promise.resolve(); });
  expect(second.container).toBeEmptyDOMElement();
});
