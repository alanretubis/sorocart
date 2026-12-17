import { renderHook, act, waitFor } from '@testing-library/react';
import { usePaymentSettings } from '@/hooks/usePaymentSettings';

const json = (status: number, body: unknown) => Promise.resolve({ ok: status < 400, status, json: () => Promise.resolve(body) } as Response);
let fetchMock: jest.Mock;
beforeEach(() => { fetchMock = jest.fn(); global.fetch = fetchMock; });
const settings = (over = {}) => ({ address: 'GOWNER', isDefault: true, warnings: [], holdPayments: false, holdingAvailable: false, ...over });

test('loads for the wallet and clears when there is none', async () => {
  fetchMock.mockImplementationOnce(() => json(200, settings()));
  let key: string | null = 'GOWNER';
  const { result, rerender } = renderHook(() => usePaymentSettings(key));
  expect(result.current.isLoading).toBe(true);
  await waitFor(() => expect(result.current.settings).toEqual(settings()));
  expect(fetchMock).toHaveBeenCalledWith('/api/store/payment-settings', expect.anything());
  key = null;
  rerender();
  await waitFor(() => expect(result.current.settings).toBeNull());
  expect(result.current.isLoading).toBe(false);
});

test('a failed load reports an error', async () => {
  fetchMock.mockImplementationOnce(() => json(500, {}));
  const { result } = renderHook(() => usePaymentSettings('GOWNER'));
  await waitFor(() => expect(result.current.error).toBe("Couldn't load your payment settings."));
  expect(result.current.settings).toBeNull();
});

test('save PATCHes the address and updates the settings, then reloads the warnings', async () => {
  fetchMock.mockImplementationOnce(() => json(200, settings()));
  const { result } = renderHook(() => usePaymentSettings('GOWNER'));
  await waitFor(() => expect(result.current.settings).not.toBeNull());
  fetchMock.mockImplementationOnce(() => json(200, { address: 'GNEW', isDefault: false }));
  fetchMock.mockImplementationOnce(() => json(200, settings({ address: 'GNEW', isDefault: false, warnings: ['No trustline.'] })));
  await act(() => result.current.save('GNEW'));
  expect(fetchMock).toHaveBeenNthCalledWith(2, '/api/store/payment-settings', expect.objectContaining({ method: 'PATCH', body: JSON.stringify({ address: 'GNEW' }) }));
  await waitFor(() => expect(result.current.settings).toEqual(settings({ address: 'GNEW', isDefault: false, warnings: ['No trustline.'] })));
});

test('save(null) resets to the default', async () => {
  fetchMock.mockImplementationOnce(() => json(200, settings({ address: 'GNEW', isDefault: false })));
  const { result } = renderHook(() => usePaymentSettings('GOWNER'));
  await waitFor(() => expect(result.current.settings?.isDefault).toBe(false));
  fetchMock.mockImplementationOnce(() => json(200, { address: 'GOWNER', isDefault: true }));
  fetchMock.mockImplementationOnce(() => json(200, settings()));
  await act(() => result.current.save(null));
  expect(fetchMock).toHaveBeenNthCalledWith(2, '/api/store/payment-settings', expect.objectContaining({ body: JSON.stringify({ address: null }) }));
  await waitFor(() => expect(result.current.settings?.isDefault).toBe(true));
});

test('a rejected save keeps the settings and rejects with the server message; a 401 raises session-expired', async () => {
  fetchMock.mockImplementationOnce(() => json(200, settings()));
  const { result } = renderHook(() => usePaymentSettings('GOWNER'));
  await waitFor(() => expect(result.current.settings).not.toBeNull());
  fetchMock.mockImplementationOnce(() => json(400, { error: 'Enter a valid Stellar address (it starts with G).' }));
  await act(async () => { await expect(result.current.save('bad')).rejects.toThrow('Enter a valid Stellar address (it starts with G).'); });
  expect(result.current.settings).toEqual(settings());
  const expired = jest.fn();
  window.addEventListener('sorocart-session-expired', expired);
  fetchMock.mockImplementationOnce(() => json(401, {}));
  await act(async () => { await expect(result.current.save('x')).rejects.toThrow(); });
  expect(expired).toHaveBeenCalled();
  window.removeEventListener('sorocart-session-expired', expired);
});

test('an account with no wallet loads with no address, and loads again once a wallet is linked', async () => {
  fetchMock.mockImplementationOnce(() => json(200, settings({ address: null })));
  let wallet: string | null = null;
  const { result, rerender } = renderHook(() => usePaymentSettings('acct-1', null, wallet));
  await waitFor(() => expect(result.current.isLoading).toBe(false));
  expect(result.current).toMatchObject({ error: null, settings: { address: null, isDefault: true, warnings: [] } });
  fetchMock.mockImplementationOnce(() => json(200, settings({ address: 'GLINKED' })));
  wallet = 'GLINKED';
  rerender();
  await waitFor(() => expect(result.current.settings?.address).toBe('GLINKED'));
});

test('an answer without an address is still a failed load', async () => {
  fetchMock.mockImplementationOnce(() => json(200, {}));
  const { result } = renderHook(() => usePaymentSettings('acct-1'));
  await waitFor(() => expect(result.current.error).toBe("Couldn't load your payment settings."));
});
