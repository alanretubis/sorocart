import { act, renderHook, waitFor } from '@testing-library/react';
import { useAuthStore } from '@/store/authStore';
import { useContactSubmissionCount } from '@/hooks/useContactSubmissionCount';
import { useHandleAvailability } from '@/hooks/useHandleAvailability';
import { useIssueCount } from '@/hooks/useIssueCount';
import { useNewsletterSubscriberCount } from '@/hooks/useNewsletterSubscriberCount';
import { useOrders } from '@/hooks/useOrders';
import { usePaymentSettings } from '@/hooks/usePaymentSettings';
import { useProducts } from '@/hooks/useProducts';
import { useStoreLayout } from '@/hooks/useStoreLayout';
import { useStorePublish } from '@/hooks/useStorePublish';
import { DEFAULT_THEME } from '@/lib/themePresets';
import type { StoreComponent } from '@/types/store';

// Two tabs share one session cookie: the page works as acct-A while another tab signed in as acct-B. Every owner
// request names acct-A, and a 409 account_changed keeps the owner's work without sending it again.
const MESSAGE = 'You are now signed in to a different account. Reload this page to continue.';
const text = (id: string): StoreComponent => ({ id, position: 0, type: 'TEXT_BLOCK', props: { heading: id, content: '' } });
type Call = { url: string; method: string; account: string | null; body: Record<string, unknown> | null };
let calls: Call[];
// The account the shared cookie belongs to.
let session: string;
const answers = (url: string): unknown => {
  if (url.includes('/layout')) return { layout: [], theme: {}, pages: [], navigation: null, success: true, storeId: 's-new' };
  if (url.includes('/products')) return { products: [{ id: 'p1', name: 'Mug' }], product: { id: 'p2', name: 'Cup' } };
  if (url.includes('/orders')) return { orders: [], pendingCount: 0, order: { number: 1, status: 'FULFILLED' } };
  if (url.includes('/issues')) return { unread: 1, open: 1 };
  if (url.includes('/payment-settings')) return { address: null, isDefault: true, warnings: [] };
  if (url.includes('/published')) return { publishedAt: null };
  if (url.includes('/handle')) return { available: true, handle: 'shop' };
  return { count: 3 };
};

beforeEach(() => {
  calls = [];
  session = 'acct-A';
  jest.spyOn(console, 'error').mockImplementation(() => undefined);
  // What the auth store says must not matter: the id is the one the work belongs to.
  useAuthStore.setState({ account: { id: 'acct-other', email: null, wallet: null, method: 'EMAIL', google: false }, isConnected: true });
  global.fetch = jest.fn(async (url: string, init?: RequestInit) => {
    const account = new Headers(init?.headers).get('X-SoroCart-Account');
    calls.push({ url, method: init?.method ?? 'GET', account, body: typeof init?.body === 'string' ? JSON.parse(init.body) as Record<string, unknown> : null });
    const refused = account !== null && account !== session;
    const body = refused ? { error: MESSAGE, code: 'account_changed' } : answers(url);
    return { ok: !refused, status: refused ? 409 : 200, headers: new Headers(), json: async () => body } as Response;
  }) as unknown as typeof fetch;
});
afterEach(() => jest.restoreAllMocks());

const writes = () => calls.filter((c) => c.method !== 'GET');
const expectAllNamed = (count: number) => {
  expect(calls.length).toBeGreaterThanOrEqual(count);
  for (const call of calls) expect([call.method, call.url, call.account]).toEqual([call.method, call.url, 'acct-A']);
};

test('the draft is read and saved as the account it was loaded for', async () => {
  const { result } = renderHook(() => useStoreLayout('acct-A'));
  await waitFor(() => expect(result.current.isLoading).toBe(false));
  await act(async () => { result.current.updateDraft({ components: [text('a')] }); });
  expect(writes()).toHaveLength(1);
  expectAllNamed(2);
});

test('products, orders, payment settings, publishing, counts and handle checks name the account', async () => {
  const products = renderHook(() => useProducts('acct-A', false, 's-1'));
  const orders = renderHook(() => useOrders('acct-A'));
  const payment = renderHook(() => usePaymentSettings('acct-A'));
  const publish = renderHook(() => useStorePublish('acct-A', undefined, 's-1'));
  renderHook(() => useIssueCount('acct-A'));
  renderHook(() => useContactSubmissionCount('acct-A'));
  renderHook(() => useNewsletterSubscriberCount('acct-A'));
  const handle = renderHook(() => useHandleAvailability('acct-A', 'shop'));
  await waitFor(() => expect(handle.result.current.state).toBe('available'));
  await waitFor(() => expect(products.result.current.products).toHaveLength(1));
  await act(() => products.result.current.addProduct({ name: 'Cup', priceAmount: 1 } as never));
  await act(() => products.result.current.updateProduct('p1', { name: 'Big mug' }));
  await act(() => products.result.current.removeProduct('p1'));
  await act(() => orders.result.current.fulfill(1));
  await act(() => payment.result.current.save('GNEW'));
  await act(async () => { await publish.result.current.publish(); });
  expect(writes()).toHaveLength(6);
  expectAllNamed(14);
});

test('a product for an account with no store yet, sent with no storeId, names the account', async () => {
  const { result } = renderHook(() => useProducts('acct-A', false, null));
  await act(() => result.current.addProduct({ name: 'Cup', priceAmount: 1 } as never));
  expect(writes()[0].body).not.toHaveProperty('storeId');
  expectAllNamed(1);
});

test('the public product list of a storefront names no account', async () => {
  const { result } = renderHook(() => useProducts('cedar-goods'));
  await waitFor(() => expect(result.current.isLoading).toBe(false));
  expect(calls).toEqual([expect.objectContaining({ method: 'GET', account: null })]);
});

describe('the draft after another tab signed in to another account', () => {
  async function loaded(autoSave = true) {
    const hook = renderHook((props: { autoSave: boolean }) => useStoreLayout('acct-A', props), { initialProps: { autoSave } });
    await waitFor(() => expect(hook.result.current.isLoading).toBe(false));
    session = 'acct-B';
    return hook;
  }

  test('auto-save stops: the draft stays on screen with the message, and later edits are held back', async () => {
    const expired = jest.fn();
    window.addEventListener('sorocart-session-expired', expired);
    const { result } = await loaded();
    await act(async () => { result.current.updateDraft({ components: [text('a')] }); });
    expect(result.current.saveError).toBe(MESSAGE);
    expect(result.current.accountChanged).toBe(true);
    expect(result.current.components).toEqual([text('a')]);
    expect(result.current.hasUnsavedChanges).toBe(true);
    expect(writes()).toHaveLength(1);
    await act(async () => { result.current.updateDraft({ theme: { ...DEFAULT_THEME, brandName: 'Mine' } }); });
    await act(async () => { result.current.updateDraft({ components: [text('a'), text('b')] }); });
    expect(writes()).toHaveLength(1);
    expect(result.current.components.map((c) => c.id)).toEqual(['a', 'b']);
    expect(result.current.saveError).toBe(MESSAGE);
    // The session did not expire: asking to sign in again would be wrong.
    expect(expired).not.toHaveBeenCalled();
    window.removeEventListener('sorocart-session-expired', expired);
  });

  test('Save sends once per click, and works again when the account is back', async () => {
    const { result } = await loaded(false);
    await act(async () => { result.current.updateDraft({ components: [text('a')] }); });
    await act(async () => { expect(await result.current.flushSaves()).toBe(false); });
    expect(writes()).toHaveLength(1);
    session = 'acct-A';
    await act(async () => { expect(await result.current.flushSaves()).toBe(true); });
    expect(writes()).toHaveLength(2);
    expect(result.current).toMatchObject({ saveError: null, accountChanged: false, hasUnsavedChanges: false });
  });

  test('turning auto-save on again does not bring the retries back', async () => {
    const { result, rerender } = await loaded(false);
    await act(async () => { result.current.updateDraft({ components: [text('a')] }); });
    await act(async () => { await result.current.flushSaves(); });
    await act(async () => { rerender({ autoSave: true }); });
    const sent = writes().length;
    await act(async () => { result.current.updateDraft({ components: [text('a'), text('b')] }); });
    expect(writes()).toHaveLength(sent);
  });

  test('checking the draft again is refused and says why', async () => {
    const { result } = await loaded();
    await act(async () => { expect(await result.current.refreshDraft()).toBe('failed'); });
    expect(result.current.accountChanged).toBe(true);
    session = 'acct-A';
    await act(async () => { expect(await result.current.refreshDraft()).toBe('unchanged'); });
    expect(result.current.accountChanged).toBe(false);
  });

  test('nothing is published: not after the refused save, and not when there was nothing to save', async () => {
    const layout = await loaded(false);
    await act(async () => { layout.result.current.updateDraft({ components: [text('a')] }); });
    const publish = renderHook(() => useStorePublish('acct-A', () => layout.result.current.flushSaves()));
    await act(async () => { expect(await publish.result.current.publish()).toBe(false); });
    expect(calls.some((c) => c.url === '/api/store/published')).toBe(false);

    const clean = renderHook(() => useStorePublish('acct-A', async () => true));
    await act(async () => { expect(await clean.result.current.publish()).toBe(false); });
    expect(clean.result.current).toMatchObject({ error: MESSAGE, publishedAt: null, walletRequired: false });
    expect(writes().at(-1)).toMatchObject({ url: '/api/store/published', account: 'acct-A' });
  });
});

test('a refused read of a draft, the orders or the payment settings says so', async () => {
  session = 'acct-B';
  const layout = renderHook(() => useStoreLayout('acct-A'));
  const orders = renderHook(() => useOrders('acct-A'));
  const payment = renderHook(() => usePaymentSettings('acct-A'));
  await waitFor(() => expect(layout.result.current).toMatchObject({ loadError: true, accountChanged: true, authError: false }));
  await waitFor(() => expect(orders.result.current.error).toBe(MESSAGE));
  await waitFor(() => expect(payment.result.current.error).toBe(MESSAGE));
});

test('a refused product or address save shows the server message', async () => {
  const products = renderHook(() => useProducts('acct-A', false, 's-1'));
  const payment = renderHook(() => usePaymentSettings('acct-A'));
  await waitFor(() => expect(products.result.current.products).toHaveLength(1));
  await waitFor(() => expect(payment.result.current.settings).not.toBeNull());
  session = 'acct-B';
  await act(async () => { await expect(products.result.current.addProduct({ name: 'Cup' } as never)).rejects.toThrow(MESSAGE); });
  await act(async () => { await expect(payment.result.current.save('GNEW')).rejects.toThrow(MESSAGE); });
  expect(products.result.current.products).toHaveLength(1);
});
