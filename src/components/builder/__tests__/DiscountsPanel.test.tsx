import { render, screen, within, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { DiscountsPanel } from '@/components/builder/DiscountsPanel';
import type { ProductDTO } from '@/types/product';
import type { DiscountView } from '@/lib/discounts/store';

const view = (over: Partial<DiscountView> = {}): DiscountView => ({
  id: 'd1', code: 'SUMMER10', kind: 'PERCENT', percent: 10, amount: null, assetCode: null, minTotal: null, expiresAt: null,
  maxUses: null, usedCount: 0, oncePerShopper: false, active: true, createdAt: '2026-11-18T01:00:00.000Z', ...over,
});
const reply = (status: number, body: unknown) => ({ ok: status < 400, status, json: async () => body }) as Response;

const fetchMock = jest.fn();
beforeEach(() => {
  fetchMock.mockReset();
  global.fetch = fetchMock as unknown as typeof fetch;
});

const callsTo = (method: string) => fetchMock.mock.calls.filter(([, init]) => (init?.method ?? 'GET') === method);

test('lists the existing codes with their status and use counts', async () => {
  fetchMock.mockResolvedValueOnce(reply(200, { discounts: [
    view({ id: 'd2', code: 'CAPPED50', maxUses: 50, usedCount: 2 }),
    view({ id: 'd3', code: 'OLDCODE', active: false, usedCount: 4 }),
  ] }));
  render(<DiscountsPanel accountId="acct-1" />);
  const capped = (await screen.findByText('CAPPED50')).closest('li')!;
  expect(within(capped).getByText('Active')).toBeInTheDocument();
  expect(within(capped).getByText('Used 2 of 50')).toBeInTheDocument();
  const old = screen.getByText('OLDCODE').closest('li')!;
  expect(within(old).getByText('Inactive')).toBeInTheDocument();
  expect(within(old).getByText('Used 4')).toBeInTheDocument();
  expect(within(old).getByRole('button', { name: 'Reactivate' })).toBeInTheDocument();
});

test('creating a percent code adds it first in the list as Active and Used 0', async () => {
  fetchMock.mockResolvedValueOnce(reply(200, { discounts: [view({ id: 'd0', code: 'OLDER5', percent: 5 })] }));
  render(<DiscountsPanel accountId="acct-1" />);
  await screen.findByText('OLDER5');
  fetchMock.mockResolvedValueOnce(reply(201, { discount: view() }));
  await userEvent.type(screen.getByLabelText('Code'), 'summer10');
  await userEvent.type(screen.getByLabelText('Percent off'), '10');
  await userEvent.click(screen.getByRole('button', { name: 'Create code' }));
  await screen.findByText('SUMMER10');
  const [url, init] = callsTo('POST')[0];
  expect(url).toBe('/api/store/discounts');
  expect(JSON.parse(init.body)).toEqual({ code: 'summer10', kind: 'PERCENT', percent: 10, oncePerShopper: false });
  const items = screen.getAllByRole('listitem');
  expect(within(items[0]).getByText('SUMMER10')).toBeInTheDocument();
  expect(within(items[0]).getByText('Active')).toBeInTheDocument();
  expect(within(items[0]).getByText('Used 0')).toBeInTheDocument();
  expect(within(items[1]).getByText('OLDER5')).toBeInTheDocument();
  expect(screen.getByLabelText('Code')).toHaveValue('');
});

test('a fixed code asks for an amount and a currency, and sends the limits', async () => {
  fetchMock.mockResolvedValueOnce(reply(200, { discounts: [] }));
  render(<DiscountsPanel accountId="acct-1" />);
  await waitFor(() => expect(fetchMock).toHaveBeenCalled());
  expect(screen.queryByLabelText('Amount off')).not.toBeInTheDocument();
  await userEvent.click(screen.getByRole('combobox', { name: 'Type' }));
  await userEvent.click(await screen.findByRole('option', { name: 'Fixed amount' }));
  expect(screen.queryByLabelText('Percent off')).not.toBeInTheDocument();
  await userEvent.click(screen.getByRole('combobox', { name: 'Currency' }));
  expect(screen.queryByRole('option', { name: 'Any currency' })).not.toBeInTheDocument();
  await userEvent.click(await screen.findByRole('option', { name: 'XLM' }));
  fetchMock.mockResolvedValueOnce(reply(201, { discount: view({ code: 'FIVEOFF', kind: 'FIXED', percent: null, amount: '5.00', assetCode: 'XLM' }) }));
  await userEvent.type(screen.getByLabelText('Code'), 'FIVEOFF');
  await userEvent.type(screen.getByLabelText('Amount off'), '5');
  await userEvent.type(screen.getByLabelText('Minimum order (optional)'), '20');
  await userEvent.type(screen.getByLabelText('Uses limit (optional)'), '50');
  await userEvent.type(screen.getByLabelText('Expires (optional)'), '2099-03-04');
  await userEvent.click(screen.getByRole('switch', { name: 'Once per shopper' }));
  await userEvent.click(screen.getByRole('button', { name: 'Create code' }));
  await screen.findByText('FIVEOFF');
  expect(JSON.parse(callsTo('POST')[0][1].body)).toEqual({
    code: 'FIVEOFF', kind: 'FIXED', amount: '5', assetCode: 'XLM', minTotal: '20', maxUses: 50, oncePerShopper: true,
    expiresAt: new Date(2099, 2, 4, 23, 59, 59, 999).toISOString(),
  });
});

test('Deactivate sends PATCH active false, then shows Inactive with Reactivate', async () => {
  fetchMock.mockResolvedValueOnce(reply(200, { discounts: [view()] }));
  render(<DiscountsPanel accountId="acct-1" />);
  const button = await screen.findByRole('button', { name: 'Deactivate' });
  fetchMock.mockResolvedValueOnce(reply(200, { discount: view({ active: false }) }));
  await userEvent.click(button);
  await waitFor(() => expect(callsTo('PATCH')).toHaveLength(1));
  const [url, init] = callsTo('PATCH')[0];
  expect(url).toBe('/api/store/discounts/d1');
  expect(JSON.parse(init.body)).toEqual({ active: false });
  expect(await screen.findByText('Inactive')).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Reactivate' })).toBeInTheDocument();
});

test('a server error on create shows in an alert and keeps what was typed', async () => {
  fetchMock.mockResolvedValueOnce(reply(200, { discounts: [] }));
  render(<DiscountsPanel accountId="acct-1" />);
  await waitFor(() => expect(fetchMock).toHaveBeenCalled());
  fetchMock.mockResolvedValueOnce(reply(409, { error: 'A code with that name already exists.' }));
  await userEvent.type(screen.getByLabelText('Code'), 'SUMMER10');
  await userEvent.type(screen.getByLabelText('Percent off'), '10');
  await userEvent.click(screen.getByRole('button', { name: 'Create code' }));
  expect(await screen.findByRole('alert')).toHaveTextContent('A code with that name already exists.');
  expect(screen.getByLabelText('Code')).toHaveValue('SUMMER10');
});

test("a failed list load is shown in an alert", async () => {
  fetchMock.mockResolvedValueOnce(reply(500, { error: 'Internal Server Error' }));
  render(<DiscountsPanel accountId="acct-1" />);
  expect(await screen.findByRole('alert')).toHaveTextContent("Couldn't load your discount codes.");
});

const product = (priceAssetCode: string) => ({ priceAssetCode }) as ProductDTO;

async function openCurrency() {
  await userEvent.click(screen.getByRole('combobox', { name: 'Type' }));
  await userEvent.click(await screen.findByRole('option', { name: 'Fixed amount' }));
  await userEvent.click(screen.getByRole('combobox', { name: 'Currency' }));
}

test('currency options add the owner\'s product currencies, upper-cased, without duplicates', async () => {
  fetchMock.mockResolvedValueOnce(reply(200, { discounts: [] }));
  render(<DiscountsPanel accountId="acct-1" products={[product('php'), product('XLM'), product('PHP'), product('eur')]} />);
  await waitFor(() => expect(fetchMock).toHaveBeenCalled());
  await openCurrency();
  const names = (await screen.findAllByRole('option')).map((o) => o.textContent);
  expect(names).toEqual(['XLM', 'USDC', 'EUR', 'PHP']);
});

test('a fixed code can be created in a product currency', async () => {
  fetchMock.mockResolvedValueOnce(reply(200, { discounts: [] }));
  render(<DiscountsPanel accountId="acct-1" products={[product('php')]} />);
  await waitFor(() => expect(fetchMock).toHaveBeenCalled());
  await openCurrency();
  await userEvent.click(await screen.findByRole('option', { name: 'PHP' }));
  fetchMock.mockResolvedValueOnce(reply(201, { discount: view({ code: 'PESOOFF', kind: 'FIXED', percent: null, amount: '50', assetCode: 'PHP' }) }));
  await userEvent.type(screen.getByLabelText('Code'), 'PESOOFF');
  await userEvent.type(screen.getByLabelText('Amount off'), '50');
  await userEvent.click(screen.getByRole('button', { name: 'Create code' }));
  await screen.findByText('PESOOFF');
  expect(JSON.parse(callsTo('POST')[0][1].body)).toMatchObject({ kind: 'FIXED', amount: '50', assetCode: 'PHP' });
});

test('without products only XLM and USDC are offered', async () => {
  fetchMock.mockResolvedValueOnce(reply(200, { discounts: [] }));
  render(<DiscountsPanel accountId="acct-1" />);
  await waitFor(() => expect(fetchMock).toHaveBeenCalled());
  await openCurrency();
  expect((await screen.findAllByRole('option')).map((o) => o.textContent)).toEqual(['XLM', 'USDC']);
});

test('Reactivate sends PATCH active true, then shows Active with Deactivate', async () => {
  fetchMock.mockResolvedValueOnce(reply(200, { discounts: [view({ active: false })] }));
  render(<DiscountsPanel accountId="acct-1" />);
  const row = (await screen.findByText('SUMMER10')).closest('li')!;
  fetchMock.mockResolvedValueOnce(reply(200, { discount: view({ active: true }) }));
  await userEvent.click(within(row).getByRole('button', { name: 'Reactivate' }));
  expect(await within(row).findByText('Active')).toBeInTheDocument();
  expect(within(row).getByRole('button', { name: 'Deactivate' })).toBeInTheDocument();
  const [url, init] = callsTo('PATCH')[0];
  expect(url).toBe('/api/store/discounts/d1');
  expect(JSON.parse(init.body)).toEqual({ active: true });
});

test('a failed Deactivate shows the server message in an alert and leaves the code Active', async () => {
  fetchMock.mockResolvedValueOnce(reply(200, { discounts: [view()] }));
  render(<DiscountsPanel accountId="acct-1" />);
  const row = (await screen.findByText('SUMMER10')).closest('li')!;
  fetchMock.mockResolvedValueOnce(reply(404, { error: 'Discount code not found.' }));
  await userEvent.click(within(row).getByRole('button', { name: 'Deactivate' }));
  expect(await screen.findByRole('alert')).toHaveTextContent('Discount code not found.');
  expect(within(row).getByText('Active')).toBeInTheDocument();
  expect(within(row).getByRole('button', { name: 'Deactivate' })).toBeEnabled();
});

test('a failed Deactivate with no reachable server says it could not change the code', async () => {
  fetchMock.mockResolvedValueOnce(reply(200, { discounts: [view()] }));
  render(<DiscountsPanel accountId="acct-1" />);
  const row = (await screen.findByText('SUMMER10')).closest('li')!;
  fetchMock.mockRejectedValueOnce(new Error('offline'));
  await userEvent.click(within(row).getByRole('button', { name: 'Deactivate' }));
  expect(await screen.findByRole('alert')).toHaveTextContent("Couldn't change the code.");
});

test('an expired wallet session (401) tells the rest of the app, so it can ask the owner to verify again', async () => {
  const expired = jest.fn();
  window.addEventListener('sorocart-session-expired', expired);
  try {
    fetchMock.mockResolvedValueOnce(reply(401, { error: 'Verify your wallet to continue.' }));
    render(<DiscountsPanel accountId="acct-1" />);
    await waitFor(() => expect(expired).toHaveBeenCalledTimes(1));
  } finally { window.removeEventListener('sorocart-session-expired', expired); }
});

test('after creating a fixed code the form is cleared, including the currency', async () => {
  fetchMock.mockResolvedValueOnce(reply(200, { discounts: [] }));
  render(<DiscountsPanel accountId="acct-1" />);
  await waitFor(() => expect(fetchMock).toHaveBeenCalled());
  await openCurrency();
  await userEvent.click(await screen.findByRole('option', { name: 'XLM' }));
  expect(screen.getByRole('combobox', { name: 'Currency' })).toHaveTextContent('XLM');
  fetchMock.mockResolvedValueOnce(reply(201, { discount: view({ code: 'FIVEOFF', kind: 'FIXED', percent: null, amount: '5.00', assetCode: 'XLM' }) }));
  await userEvent.type(screen.getByLabelText('Code'), 'FIVEOFF');
  await userEvent.type(screen.getByLabelText('Amount off'), '5');
  await userEvent.click(screen.getByRole('button', { name: 'Create code' }));
  await screen.findByText('FIVEOFF');
  expect(screen.getByLabelText('Code')).toHaveValue('');
  expect(screen.getByLabelText('Amount off')).toHaveValue('');
  expect(screen.getByRole('combobox', { name: 'Currency' })).toHaveTextContent('Choose currency');
});
