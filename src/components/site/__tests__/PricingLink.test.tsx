import { act, render, screen } from '@testing-library/react';
import { PricingLink } from '../PricingLink';

const originalFetch = global.fetch;
afterEach(() => { global.fetch = originalFetch; });
const answer = (response: Promise<Partial<Response>>) => { global.fetch = jest.fn(() => response) as unknown as typeof fetch; };

test('links to the pricing page while it is visible', async () => {
  answer(Promise.resolve({ ok: true, json: async () => ({ visible: true }) }));
  render(<PricingLink>Pricing</PricingLink>);
  expect(await screen.findByRole('link', { name: 'Pricing' })).toHaveAttribute('href', '/pricing');
});

test.each([
  ['it is hidden', () => Promise.resolve({ ok: true, json: async () => ({ visible: false }) })],
  ['the server fails', () => Promise.resolve({ ok: false, json: async () => ({ error: 'x' }) })],
  ['the network fails', () => Promise.reject(new Error('offline'))],
])('shows nothing when %s', async (_name, response) => {
  answer(response());
  const { container } = render(<PricingLink>Pricing</PricingLink>);
  await act(async () => { await Promise.resolve(); });
  expect(container).toBeEmptyDOMElement();
});
