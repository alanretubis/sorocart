import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { StoreAddressField } from '@/components/builder/StoreAddressField';

const STORE = { id: 's-1', handle: 'old-shop', name: 'Old shop' };
const json = (status: number, body: unknown) => Promise.resolve({ ok: status < 400, status, json: () => Promise.resolve(body) } as Response);
let fetchMock: jest.Mock;
beforeEach(() => { fetchMock = jest.fn(); global.fetch = fetchMock; });

test('a store not saved yet has no address field', () => {
  render(<StoreAddressField accountId="acct-1" store={null} onRenamed={jest.fn()} />);
  expect(screen.queryByLabelText('Store address')).not.toBeInTheDocument();
  expect(screen.getByText('Your store gets its address when you first save it.')).toBeInTheDocument();
});

test('shows the current address and checks nothing until it changes', () => {
  render(<StoreAddressField accountId="acct-1" store={STORE} onRenamed={jest.fn()} />);
  expect(screen.getByLabelText('Store address')).toHaveValue('old-shop');
  expect(screen.getByRole('status')).toHaveTextContent('Shoppers find your store at /s/old-shop.');
  expect(screen.getByRole('button', { name: 'Save address' })).toBeDisabled();
  expect(fetchMock).not.toHaveBeenCalled();
});

test('a taken address is reported and cannot be saved', async () => {
  fetchMock.mockImplementation(() => json(200, { available: false, error: 'That handle is taken.' }));
  render(<StoreAddressField accountId="acct-1" store={STORE} onRenamed={jest.fn()} />);
  const input = screen.getByLabelText('Store address');
  await userEvent.clear(input);
  await userEvent.type(input, 'taken');
  expect(await screen.findByText('That handle is taken.')).toBeInTheDocument();
  expect(fetchMock).toHaveBeenLastCalledWith('/api/stores/handle?handle=taken&storeId=s-1', expect.objectContaining({ cache: 'no-store' }));
  expect(screen.getByRole('button', { name: 'Save address' })).toBeDisabled();
});

test('an available address is saved for this store and the old one keeps working', async () => {
  const onRenamed = jest.fn();
  fetchMock.mockImplementation((url: string) => (url.startsWith('/api/stores/handle')
    ? json(200, { available: true, handle: 'new-shop' })
    : json(200, { handle: 'new-shop' })));
  render(<StoreAddressField accountId="acct-1" store={STORE} onRenamed={onRenamed} />);
  const input = screen.getByLabelText('Store address');
  await userEvent.clear(input);
  await userEvent.type(input, 'New-Shop');
  expect(await screen.findByText('/s/new-shop is available.')).toBeInTheDocument();
  await userEvent.click(screen.getByRole('button', { name: 'Save address' }));
  expect(await screen.findByText('Address saved. Links to your old address keep working.')).toBeInTheDocument();
  expect(fetchMock).toHaveBeenLastCalledWith('/api/stores/s-1/handle', expect.objectContaining({ method: 'PATCH', body: JSON.stringify({ handle: 'new-shop' }) }));
  expect(onRenamed).toHaveBeenCalledWith('new-shop');
});

test('a refused rename shows the server message', async () => {
  fetchMock.mockImplementation((url: string) => (url.startsWith('/api/stores/handle')
    ? json(200, { available: true, handle: 'next' })
    : json(429, { error: 'You can change the address 3 times in 30 days.' })));
  const onRenamed = jest.fn();
  render(<StoreAddressField accountId="acct-1" store={STORE} onRenamed={onRenamed} />);
  await userEvent.clear(screen.getByLabelText('Store address'));
  await userEvent.type(screen.getByLabelText('Store address'), 'next');
  await screen.findByText('/s/next is available.');
  await userEvent.click(screen.getByRole('button', { name: 'Save address' }));
  await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent('You can change the address 3 times in 30 days.'));
  expect(onRenamed).not.toHaveBeenCalled();
});
