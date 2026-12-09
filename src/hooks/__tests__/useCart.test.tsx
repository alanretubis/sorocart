import React from 'react';
import { render, screen, waitFor, act } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { CartProvider, useCart } from '@/hooks/useCart';

const json = (status: number, body: unknown) => Promise.resolve({ ok: status < 400, status, json: () => Promise.resolve(body) } as Response);
const view = (n: number) => ({ lines: n ? [{ productId: 'p1', name: 'Mug', imageUrl: null, unitPrice: '2.50', assetCode: 'XLM', quantity: n, available: 5, lineTotal: '5.00' }] : [], total: n ? '5.00' : null, assetCode: n ? 'XLM' : null, itemCount: n, issues: [] });
let fetchMock: jest.Mock;
beforeEach(() => { fetchMock = jest.fn(); global.fetch = fetchMock; });

function Probe() {
  const cart = useCart();
  if (!cart) return <p>no provider</p>;
  return (
    <div>
      <p data-testid="count">{cart.itemCount}</p>
      <p data-testid="busy">{cart.busyId ?? 'none'}</p>
      <p data-testid="load">{cart.loadFailed ? 'failed' : 'ok'}</p>
      {cart.error && <p role="alert">{cart.error}</p>}
      <button onClick={() => { void cart.refresh(); }}>refresh</button>
      <button onClick={() => { void cart.add('p1'); }}>add</button>
      <button onClick={() => { void cart.setQuantity('p1', 0); }}>remove</button>
    </div>
  );
}
const renderProbe = () => render(<CartProvider publicKey="GABC"><Probe /></CartProvider>);

test('useCart is null outside a provider', () => {
  render(<Probe />);
  expect(screen.getByText('no provider')).toBeInTheDocument();
});

test('the provider loads the cart on mount', async () => {
  fetchMock.mockImplementationOnce(() => json(200, { cart: view(2) }));
  renderProbe();
  await waitFor(() => expect(screen.getByTestId('count')).toHaveTextContent('2'));
  expect(fetchMock).toHaveBeenCalledWith('/api/shopper/cart?store=GABC');
});

test('add posts the product with quantity 1 and replaces the cart', async () => {
  fetchMock.mockImplementationOnce(() => json(200, { cart: view(0) }));
  renderProbe();
  await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
  fetchMock.mockImplementationOnce(() => json(200, { cart: view(1) }));
  await userEvent.click(screen.getByText('add'));
  expect(fetchMock).toHaveBeenLastCalledWith('/api/shopper/cart/items', expect.objectContaining({
    method: 'POST', body: JSON.stringify({ store: 'GABC', productId: 'p1', quantity: 1 }),
  }));
  await waitFor(() => expect(screen.getByTestId('count')).toHaveTextContent('1'));
});

test('busyId marks the product being changed and clears afterwards', async () => {
  fetchMock.mockImplementationOnce(() => json(200, { cart: view(0) }));
  renderProbe();
  await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
  let release!: (r: Response) => void;
  fetchMock.mockImplementationOnce(() => new Promise((r) => { release = r; }));
  await userEvent.click(screen.getByText('add'));
  expect(screen.getByTestId('busy')).toHaveTextContent('p1');
  await act(async () => { release({ ok: true, status: 200, json: () => Promise.resolve({ cart: view(1) }) } as Response); });
  await waitFor(() => expect(screen.getByTestId('busy')).toHaveTextContent('none'));
});

test('a rejected add keeps the cart and shows the server message', async () => {
  fetchMock.mockImplementationOnce(() => json(200, { cart: view(1) }));
  renderProbe();
  await waitFor(() => expect(screen.getByTestId('count')).toHaveTextContent('1'));
  fetchMock.mockImplementationOnce(() => json(409, { error: 'Only 5 left.' }));
  await userEvent.click(screen.getByText('add'));
  expect(await screen.findByRole('alert')).toHaveTextContent('Only 5 left.');
  expect(screen.getByTestId('count')).toHaveTextContent('1');
});

test('a failed refresh keeps the last cart until a successful change replaces it', async () => {
  fetchMock.mockImplementationOnce(() => json(200, { cart: view(1) }));
  renderProbe();
  await waitFor(() => expect(screen.getByTestId('count')).toHaveTextContent('1'));

  fetchMock.mockImplementationOnce(() => json(503, { cart: view(5) }));
  await userEvent.click(screen.getByText('refresh'));
  expect(screen.getByTestId('load')).toHaveTextContent('failed');
  expect(screen.getByTestId('count')).toHaveTextContent('1');

  fetchMock.mockImplementationOnce(() => json(200, { cart: view(2) }));
  await userEvent.click(screen.getByText('add'));
  expect(screen.getByTestId('load')).toHaveTextContent('ok');
  expect(screen.getByTestId('count')).toHaveTextContent('2');
});

test('a late cart read cannot overwrite a successful change', async () => {
  let release!: (r: Response) => void;
  fetchMock.mockImplementationOnce(() => new Promise<Response>((resolve) => { release = resolve; }));
  renderProbe();
  fetchMock.mockImplementationOnce(() => json(200, { cart: view(1) }));
  await userEvent.click(screen.getByText('add'));
  await waitFor(() => expect(screen.getByTestId('count')).toHaveTextContent('1'));

  const stale = await json(200, { cart: view(0) });
  await act(async () => { release(stale); });
  expect(screen.getByTestId('count')).toHaveTextContent('1');
});

test('setQuantity PATCHes and a failed load leaves an empty cart', async () => {
  fetchMock.mockImplementationOnce(() => Promise.reject(new Error('offline')));
  renderProbe();
  await waitFor(() => expect(screen.getByTestId('count')).toHaveTextContent('0'));
  fetchMock.mockImplementationOnce(() => json(200, { cart: view(0) }));
  await userEvent.click(screen.getByText('remove'));
  expect(fetchMock).toHaveBeenLastCalledWith('/api/shopper/cart/items', expect.objectContaining({
    method: 'PATCH', body: JSON.stringify({ store: 'GABC', productId: 'p1', quantity: 0 }),
  }));
});

describe('quick changes to different products', () => {
  function TwoProducts() {
    const cart = useCart()!;
    return (
      <div>
        <p data-testid="count">{cart.itemCount}</p>
        <button onClick={() => { void cart.add('mug'); }}>add mug</button>
        <button onClick={() => { void cart.add('pen'); }}>add pen</button>
      </div>
    );
  }
  const deferred = () => { let resolve!: (r: Response) => void; const promise = new Promise<Response>((r) => { resolve = r; }); return { promise, resolve }; };
  const posts = () => fetchMock.mock.calls.filter(([, init]) => init?.method === 'POST');
  const respond = (n: number) => ({ ok: true, status: 200, json: () => Promise.resolve({ cart: { ...view(n), itemCount: n } }) } as Response);

  // A first-time visitor has no cart cookie yet. Sent together, each request would create its own guest cart
  // and the page would keep only one of them, so the second change waits for the first to finish.
  test('are sent one at a time, in order, and the page shows the last answer', async () => {
    const first = deferred();
    const second = deferred();
    fetchMock.mockImplementationOnce(() => json(200, { cart: view(0) }))
      .mockImplementationOnce(() => first.promise)
      .mockImplementationOnce(() => second.promise);
    render(<CartProvider publicKey="GABC"><TwoProducts /></CartProvider>);
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
    await userEvent.click(screen.getByRole('button', { name: 'add mug' }));
    await userEvent.click(screen.getByRole('button', { name: 'add pen' }));
    expect(posts()).toHaveLength(1);
    expect(JSON.parse(posts()[0][1].body).productId).toBe('mug');
    await act(async () => { first.resolve(respond(1)); });
    await waitFor(() => expect(posts()).toHaveLength(2));
    expect(JSON.parse(posts()[1][1].body).productId).toBe('pen');
    await act(async () => { second.resolve(respond(2)); });
    await waitFor(() => expect(screen.getByTestId('count')).toHaveTextContent('2'));
  });

  test('a failed change does not block the next one', async () => {
    fetchMock.mockImplementationOnce(() => json(200, { cart: view(0) }))
      .mockImplementationOnce(() => Promise.reject(new Error('offline')))
      .mockImplementationOnce(() => Promise.resolve(respond(1)));
    render(<CartProvider publicKey="GABC"><TwoProducts /></CartProvider>);
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
    await userEvent.click(screen.getByRole('button', { name: 'add mug' }));
    await userEvent.click(screen.getByRole('button', { name: 'add pen' }));
    await waitFor(() => expect(posts()).toHaveLength(2));
    await waitFor(() => expect(screen.getByTestId('count')).toHaveTextContent('1'));
  });
});

test.each([
  ['a network failure', () => Promise.reject(new Error('offline'))],
  ['a server error', () => json(500, { error: 'x' })],
  ['an answer without a cart', () => json(200, {})],
])('%s on load sets loadFailed, and a refresh that works clears it', async (_name, answer) => {
  fetchMock.mockImplementationOnce(answer);
  renderProbe();
  await waitFor(() => expect(screen.getByTestId('load')).toHaveTextContent('failed'));
  fetchMock.mockImplementationOnce(() => json(200, { cart: view(2) }));
  await userEvent.click(screen.getByText('refresh'));
  await waitFor(() => expect(screen.getByTestId('load')).toHaveTextContent('ok'));
  expect(screen.getByTestId('count')).toHaveTextContent('2');
});
