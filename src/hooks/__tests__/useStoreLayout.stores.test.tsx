import { act, renderHook, waitFor } from '@testing-library/react';
import { useStoreLayout } from '@/hooks/useStoreLayout';
import type { StoreComponent } from '@/types/store';

const text = (id: string, heading: string): StoreComponent => ({ id, position: 0, type: 'TEXT_BLOCK', props: { heading, content: '' } });

// GETs answer with the layout of the store named in the query (`first` without one); POSTs answer with
// `postStoreId` (what the server says the save went to).
function mockFetch(layouts: Record<string, StoreComponent[]>, postStoreId = 's-first') {
  const posts: Record<string, unknown>[] = [];
  const gets: string[] = [];
  const fn = jest.fn(async (url: string, init?: RequestInit) => {
    if (init?.method === 'POST') {
      const body = JSON.parse(init.body as string) as Record<string, unknown>;
      posts.push(body);
      return { ok: true, status: 200, json: async () => ({ success: true, storeId: body.storeId ?? postStoreId }) } as Response;
    }
    gets.push(url);
    const store = new URL(url, 'http://x').searchParams.get('storeId') ?? 'first';
    return { ok: true, status: 200, json: async () => ({ layout: layouts[store] ?? [], theme: {}, pages: [], navigation: null }) } as Response;
  });
  global.fetch = fn as unknown as typeof fetch;
  return { posts, gets };
}

test('reads and saves the selected store, naming it in the query and the body', async () => {
  const { posts, gets } = mockFetch({ 's-2': [text('b', 'Two')] });
  const { result } = renderHook(() => useStoreLayout('GOWNER', { storeId: 's-2' }));
  await waitFor(() => expect(result.current.isLoading).toBe(false));
  expect(gets).toEqual(['/api/store/layout?publicKey=GOWNER&storeId=s-2']);
  expect(result.current.components.map((c) => c.id)).toEqual(['b']);
  act(() => result.current.updateDraft({ components: [text('b', 'Two'), text('c', 'More')] }));
  await waitFor(() => expect(posts).toHaveLength(1));
  expect(posts[0]).toMatchObject({ publicKey: 'GOWNER', storeId: 's-2' });
});

test('switching stores drops the previous store\'s draft and unsent edits and loads the new one', async () => {
  const { posts } = mockFetch({ 's-1': [text('a', 'One')], 's-2': [text('b', 'Two')] });
  let storeId = 's-1';
  const { result, rerender } = renderHook(() => useStoreLayout('GOWNER', { storeId, autoSave: false }));
  await waitFor(() => expect(result.current.components.map((c) => c.id)).toEqual(['a']));
  act(() => result.current.updateDraft({ components: [text('a', 'One'), text('x', 'Unsaved')] }));
  expect(result.current.hasUnsavedChanges).toBe(true);
  storeId = 's-2';
  rerender();
  expect(result.current.isLoading).toBe(true);
  expect(result.current.components).toEqual([]);
  expect(result.current.hasUnsavedChanges).toBe(false);
  await waitFor(() => expect(result.current.components.map((c) => c.id)).toEqual(['b']));
  await act(async () => { await result.current.flushSaves(); });
  expect(posts).toEqual([]);
});

test('a first save with no store learns the created store, reports it once, and keeps the session when the page selects it', async () => {
  const { posts, gets } = mockFetch({}, 's-new');
  const onStoreCreated = jest.fn();
  let storeId: string | null = null;
  const { result, rerender } = renderHook(() => useStoreLayout('GNEW', { storeId, onStoreCreated }));
  await waitFor(() => expect(result.current.isLoading).toBe(false));
  expect(gets).toEqual(['/api/store/layout?publicKey=GNEW']);
  act(() => result.current.updateDraft({ components: [text('a', 'First')] }));
  await waitFor(() => expect(onStoreCreated).toHaveBeenCalledWith('s-new'));
  expect(posts[0]).not.toHaveProperty('storeId');
  // The page puts the new store in the URL: no reload, the draft on screen stays.
  storeId = 's-new';
  rerender();
  expect(result.current.isLoading).toBe(false);
  expect(result.current.components.map((c) => c.id)).toEqual(['a']);
  expect(gets).toHaveLength(1);
  act(() => result.current.updateDraft({ components: [text('a', 'First'), text('b', 'Second')] }));
  await waitFor(() => expect(posts).toHaveLength(2));
  expect(posts[1]).toMatchObject({ storeId: 's-new' });
  expect(onStoreCreated).toHaveBeenCalledTimes(1);
  expect(result.current.createdStoreId).toBe('s-new');
});

test('without a storeId nothing changes: no storeId is sent', async () => {
  const { posts, gets } = mockFetch({ first: [text('a', 'A')] });
  const { result } = renderHook(() => useStoreLayout('GOWNER'));
  await waitFor(() => expect(result.current.isLoading).toBe(false));
  expect(gets).toEqual(['/api/store/layout?publicKey=GOWNER']);
  act(() => result.current.updateDraft({ components: [] }));
  await waitFor(() => expect(posts).toHaveLength(1));
  // The first store already exists; learning its id is harmless and later saves name it.
  expect(posts[0]).not.toHaveProperty('storeId');
});

describe('discard', () => {
  test('puts back the loaded draft and drops unsaved edits, so nothing is sent', async () => {
    const { posts } = mockFetch({ 's-1': [text('a', 'One')] });
    const { result } = renderHook(() => useStoreLayout('GOWNER', { storeId: 's-1', autoSave: false }));
    await waitFor(() => expect(result.current.components.map((c) => c.id)).toEqual(['a']));
    act(() => result.current.updateDraft({ components: [text('a', 'One'), text('x', 'Unsaved')] }));
    expect(result.current.hasUnsavedChanges).toBe(true);
    act(() => result.current.discard());
    expect(result.current.components.map((c) => c.id)).toEqual(['a']);
    expect(result.current.hasUnsavedChanges).toBe(false);
    await act(async () => { expect(await result.current.flushSaves()).toBe(true); });
    expect(posts).toEqual([]);
  });

  test('puts back the last saved draft, not an edit whose save failed, and clears the save error', async () => {
    const posts: Record<string, unknown>[] = [];
    let failPosts = false;
    global.fetch = jest.fn(async (_url: string, init?: RequestInit) => {
      if (init?.method === 'POST') {
        posts.push(JSON.parse(init.body as string) as Record<string, unknown>);
        if (failPosts) return { ok: false, status: 500, json: async () => ({ error: 'boom' }) } as Response;
        return { ok: true, status: 200, json: async () => ({ success: true, storeId: 's-1' }) } as Response;
      }
      return { ok: true, status: 200, json: async () => ({ layout: [text('a', 'One')], theme: {}, pages: [], navigation: null }) } as Response;
    }) as unknown as typeof fetch;
    const { result } = renderHook(() => useStoreLayout('GOWNER', { storeId: 's-1', autoSave: false }));
    await waitFor(() => expect(result.current.isLoading).toBe(false));
    act(() => result.current.updateDraft({ components: [text('a', 'One'), text('b', 'Saved')] }));
    await act(async () => { expect(await result.current.flushSaves()).toBe(true); });
    failPosts = true;
    act(() => result.current.updateDraft({ components: [text('a', 'One'), text('b', 'Saved'), text('c', 'Failed')] }));
    await act(async () => { expect(await result.current.flushSaves()).toBe(false); });
    expect(result.current.saveError).not.toBeNull();
    const sent = posts.length;
    act(() => result.current.discard());
    expect(result.current.components.map((c) => c.id)).toEqual(['a', 'b']);
    expect(result.current.saveError).toBeNull();
    expect(result.current.hasUnsavedChanges).toBe(false);
    await act(async () => { expect(await result.current.flushSaves()).toBe(true); });
    expect(posts).toHaveLength(sent);
  });
});

test('signing in to a different account after the session expired drops the unsaved draft: it is never sent', async () => {
  const bodies: Record<string, unknown>[] = [];
  let expired = true;
  global.fetch = jest.fn(async (_url: string, init?: RequestInit) => {
    if (init?.method !== 'POST') return { ok: true, status: 200, json: async () => ({ layout: [], theme: {}, pages: [], navigation: null }) } as Response;
    bodies.push(JSON.parse(init.body as string));
    return expired ? { ok: false, status: 401, json: async () => ({ error: 'Sign in to continue.' }) } as Response
      : { ok: true, status: 200, json: async () => ({ storeId: 's-b' }) } as Response;
  }) as unknown as typeof fetch;
  let account = 'acct-a';
  const { result, rerender } = renderHook(() => useStoreLayout(account, { autoSave: false }));
  await waitFor(() => expect(result.current.isLoading).toBe(false));
  act(() => result.current.updateDraft({ components: [text('a', 'Account A draft')] }));
  await act(async () => { expect(await result.current.flushSaves()).toBe(false); });
  expect(bodies).toHaveLength(1);
  expired = false;
  account = 'acct-b';
  rerender();
  await waitFor(() => expect(result.current.isLoading).toBe(false));
  expect(result.current.components).toEqual([]);
  expect(result.current.hasUnsavedChanges).toBe(false);
  await act(async () => { await result.current.flushSaves(); });
  expect(bodies).toHaveLength(1);
});
