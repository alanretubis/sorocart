import { renderHook, act, waitFor } from '@testing-library/react';
import { useProducts } from '@/hooks/useProducts';
import { ProductDTO } from '@/types/product';

const base: ProductDTO = { id: 'p1', name: 'Mug', description: null, priceAmount: 10, priceAssetCode: 'XLM', imageUrl: null, inventory: 1, lowStockThreshold: 1 };
const json = (status: number, body: unknown) => Promise.resolve({ ok: status < 400, status, json: () => Promise.resolve(body) } as Response);
let fetchMock: jest.Mock;
beforeEach(() => { fetchMock = jest.fn(); global.fetch = fetchMock; });

test('updateProduct PATCHes only the given fields and replaces the product on success', async () => {
  fetchMock.mockImplementationOnce(() => json(200, { products: [base] }));
  const { result } = renderHook(() => useProducts('KEY'));
  await waitFor(() => expect(result.current.products).toHaveLength(1));
  fetchMock.mockImplementationOnce(() => json(200, { product: { ...base, category: 'Mugs', featured: true } }));
  await act(() => result.current.updateProduct('p1', { category: 'Mugs', featured: true }));
  expect(fetchMock).toHaveBeenLastCalledWith('/api/store/products/p1', expect.objectContaining({ method: 'PATCH', body: JSON.stringify({ category: 'Mugs', featured: true }) }));
  expect(result.current.products[0]).toMatchObject({ category: 'Mugs', featured: true });
});

test('a rejected update keeps the product, surfaces the server message, and signals an expired session', async () => {
  fetchMock.mockImplementationOnce(() => json(200, { products: [base] }));
  const { result } = renderHook(() => useProducts('KEY'));
  await waitFor(() => expect(result.current.products).toHaveLength(1));
  fetchMock.mockImplementationOnce(() => json(400, { error: 'compareAtPrice must be greater than priceAmount' }));
  await act(async () => { await expect(result.current.updateProduct('p1', { compareAtPrice: 5 })).rejects.toThrow('compareAtPrice must be greater'); });
  expect(result.current.products[0]).toEqual(base);
  const expired = jest.fn();
  window.addEventListener('sorocart-session-expired', expired);
  fetchMock.mockImplementationOnce(() => json(401, {}));
  await act(async () => { await expect(result.current.updateProduct('p1', { name: 'x' })).rejects.toThrow(); });
  expect(expired).toHaveBeenCalled();
  window.removeEventListener('sorocart-session-expired', expired);
});

test('an update that finishes after the wallet changed does not touch the new wallet\'s catalog', async () => {
  fetchMock.mockImplementationOnce(() => json(200, { products: [base] }));
  let key = 'A';
  const { result, rerender } = renderHook(() => useProducts(key));
  await waitFor(() => expect(result.current.products).toHaveLength(1));
  let release!: (r: Response) => void;
  fetchMock.mockImplementationOnce(() => new Promise((r) => { release = r; }));
  let pending!: Promise<void>;
  act(() => { pending = result.current.updateProduct('p1', { name: 'Late' }); });
  fetchMock.mockImplementationOnce(() => json(200, { products: [{ ...base, id: 'b1', name: 'B item' }] }));
  key = 'B';
  rerender();
  await waitFor(() => expect(result.current.products[0]?.id).toBe('b1'));
  await act(async () => { release({ ok: true, status: 200, json: () => Promise.resolve({ product: { ...base, name: 'Late' } }) } as Response); await pending; });
  expect(result.current.products.map((p) => p.name)).toEqual(['B item']);
});
