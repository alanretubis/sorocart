import { renderHook, act, waitFor } from '@testing-library/react';
import { useStoreLayout } from '@/hooks/useStoreLayout';
import { DEFAULT_THEME } from '@/lib/themePresets';
import { StoreComponent, StoreTheme } from '@/types/store';
import { validateContent } from '@/lib/storeContent';

interface PostCall {
  body: {
    publicKey: string;
    layout: StoreComponent[];
    theme: StoreTheme;
    pages: unknown[];
    navigation: unknown;
  };
  respond: (ok: boolean, error?: string, status?: number) => void;
  fail: () => void;
}

type GetResult = { ok: boolean; json?: unknown };

// Controllable fetch: GETs answer from `gets[publicKey]`; POSTs are held until
// the test responds (or answered immediately when `autoPost` is set).
function mockFetch(gets: Record<string, GetResult>) {
  const posts: PostCall[] = [];
  const state = { autoPost: false, gets };
  const fn = jest.fn(async (url: string, init?: RequestInit) => {
    if (init?.method === 'POST') {
      return new Promise<Response>((resolve, reject) => {
        const call: PostCall = {
          body: JSON.parse(init.body as string),
          respond: (ok, error, status) =>
            resolve({ ok, status: status ?? (ok ? 200 : 400), json: async () => (error ? { error } : {}) } as Response),
          fail: () => reject(new Error('network')),
        };
        posts.push(call);
        if (state.autoPost) call.respond(true);
      });
    }
    const key = decodeURIComponent(url.split('publicKey=')[1]);
    const g = state.gets[key];
    if (!g) throw new Error('network');
    return { ok: g.ok, status: g.ok ? 200 : 500, json: async () => g.json } as Response;
  });
  global.fetch = fn as unknown as typeof fetch;
  return { posts, state, fn };
}

const hero = (id: string, title: string): StoreComponent => ({
  id,
  position: 0,
  type: 'HERO',
  props: { title, subtitle: '', buttonLabel: '', buttonLink: null, align: 'center' },
});

const loaded = (extra: Record<string, unknown> = {}): GetResult => ({
  ok: true,
  json: { layout: [hero('a', 'A')], theme: {}, pages: [], navigation: null, ...extra },
});

const red: StoreTheme = { ...DEFAULT_THEME, primaryColor: '#ff0000' };

async function renderLoaded(key = 'K1', gets?: Record<string, GetResult>) {
  const net = mockFetch(gets ?? { [key]: loaded() });
  const hook = renderHook(({ k }: { k: string | null }) => useStoreLayout(k), { initialProps: { k: key } as { k: string | null } });
  await waitFor(() => expect(hook.result.current.isLoading).toBe(false));
  return { net, ...hook };
}

beforeEach(() => {
  jest.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => {
  jest.restoreAllMocks();
});

describe('loading', () => {
  test('restores a legacy brand in the draft identity so it survives removing navigation', async () => {
    const { result } = await renderLoaded('K1', {
      K1: loaded({ navigation: { style: 'navbar', brand: 'Acme', links: [] } }),
    });
    expect(result.current.theme.brandName).toBe('Acme');
    act(() => result.current.updateDraft({ navigation: null }));
    expect(result.current.theme.brandName).toBe('Acme');
  });

  test('isLoading is true on the first render for a new key and clears after a failed load', async () => {
    mockFetch({ K1: { ok: false } });
    const { result } = renderHook(() => useStoreLayout('K1'));
    expect(result.current.isLoading).toBe(true);
    await waitFor(() => expect(result.current.loadError).toBe(true));
    expect(result.current.isLoading).toBe(false);
  });

  test('retryLoad reloads after a failure', async () => {
    const net = mockFetch({ K1: { ok: false } });
    const { result } = renderHook(() => useStoreLayout('K1'));
    await waitFor(() => expect(result.current.loadError).toBe(true));
    net.state.gets.K1 = loaded();
    act(() => result.current.retryLoad());
    await waitFor(() => expect(result.current.isLoading).toBe(false));
    expect(result.current.loadError).toBe(false);
    expect(result.current.components).toHaveLength(1);
  });

  test('a legacy layout loads with normalized props, the save doesn\'t change the title, and the POST body passes the real validateContent', async () => {
    const legacy = {
      layout: [
        { id: 'h', type: 'HERO', position: 0, props: { title: 'My Shop' } },
        { id: 't', type: 'TEXT_BLOCK', position: 1, props: { content: 'Hello' } },
        { id: 'g', type: 'PRODUCT_GRID', position: 2, props: {} },
        { id: 'c', type: 'CONTACT_FORM', position: 3, props: {} },
      ],
      theme: {},
    };
    const { result, net } = await renderLoaded('K1', { K1: { ok: true, json: legacy } });
    expect(result.current.components[0]).toEqual(hero('h', 'My Shop'));
    expect(result.current.components[3].props).toEqual({ heading: 'Contact Us', intro: '' });
    expect(result.current.pages).toEqual([]);
    expect(result.current.navigation).toBeNull();
    act(() => result.current.updateDraft({ theme: red }));
    expect(net.posts[0].body.layout[0]).toEqual(hero('h', 'My Shop'));
    expect(net.posts[0].body.pages).toEqual([]);
    expect(net.posts[0].body.navigation).toBeNull();
    expect(validateContent(net.posts[0].body)).toMatchObject({ ok: true });
  });
});

describe('saving', () => {
  test('three updates during an in-flight save send exactly one more POST, containing the latest values', async () => {
    const { result, net } = await renderLoaded();
    act(() => result.current.updateDraft({ theme: red }));
    expect(net.posts).toHaveLength(1);
    act(() => result.current.updateDraft({ components: [hero('b', 'B1')] }));
    act(() => result.current.updateDraft({ components: [hero('b', 'B2')] }));
    act(() => result.current.updateDraft({ components: [hero('b', 'B3')] }));
    expect(net.posts).toHaveLength(1);
    await act(async () => net.posts[0].respond(true));
    await waitFor(() => expect(net.posts).toHaveLength(2));
    expect(net.posts[1].body.layout).toEqual([hero('b', 'B3')]);
    expect(net.posts[1].body.theme).toEqual(red);
    await act(async () => net.posts[1].respond(true));
    await act(async () => {});
    expect(net.posts).toHaveLength(2);
  });

  test('every POST carries the full draft', async () => {
    const { result, net } = await renderLoaded();
    act(() => result.current.updateDraft({ navigation: { style: 'sidebar', brand: 'B', links: [] } }));
    expect(net.posts[0].body).toEqual({
      publicKey: 'K1',
      layout: [hero('a', 'A')],
      theme: DEFAULT_THEME,
      pages: [],
      navigation: { style: 'sidebar', brand: 'B', links: [] },
    });
  });

  test('a patch to theme keeps a components change made just before it', async () => {
    const { result, net } = await renderLoaded();
    net.state.autoPost = true;
    act(() => {
      result.current.updateDraft({ components: [hero('z', 'Z')] });
      result.current.updateDraft({ theme: red });
    });
    expect(result.current.components).toEqual([hero('z', 'Z')]);
    expect(result.current.theme).toEqual(red);
    await act(async () => {});
    const last = net.posts[net.posts.length - 1].body;
    expect(last.layout).toEqual([hero('z', 'Z')]);
    expect(last.theme).toEqual(red);
  });

  test('updateDraft sends nothing after a failed load and changes no state', async () => {
    const net = mockFetch({ K1: { ok: false } });
    const { result } = renderHook(() => useStoreLayout('K1'));
    await waitFor(() => expect(result.current.loadError).toBe(true));
    act(() => result.current.updateDraft({ theme: red }));
    expect(result.current.theme).toEqual(DEFAULT_THEME);
    expect(net.posts).toHaveLength(0);
  });

  test('updateDraft sends nothing before the load finishes', async () => {
    const net = mockFetch({ K1: loaded() });
    const { result } = renderHook(() => useStoreLayout('K1'));
    act(() => result.current.updateDraft({ theme: red }));
    expect(net.posts).toHaveLength(0);
    expect(result.current.theme).toEqual(DEFAULT_THEME);
    await waitFor(() => expect(result.current.isLoading).toBe(false));
    expect(result.current.theme).toEqual(DEFAULT_THEME);
  });
});

describe('flushSaves', () => {
  test('resolves true when nothing was saved', async () => {
    const { result } = await renderLoaded();
    await expect(result.current.flushSaves()).resolves.toBe(true);
  });

  test('resolves false without a successful load', async () => {
    mockFetch({ K1: { ok: false } });
    const { result } = renderHook(() => useStoreLayout('K1'));
    await waitFor(() => expect(result.current.loadError).toBe(true));
    await expect(result.current.flushSaves()).resolves.toBe(false);
  });

  test('flushSaves resolves only after the newest edit has been accepted', async () => {
    const { result, net } = await renderLoaded();
    act(() => result.current.updateDraft({ theme: red }));
    act(() => result.current.updateDraft({ components: [hero('n', 'N')] }));
    let done = false;
    let value: boolean | undefined;
    const p = result.current.flushSaves().then((v) => {
      done = true;
      value = v;
    });
    await act(async () => net.posts[0].respond(true));
    await act(async () => {});
    expect(done).toBe(false);
    await waitFor(() => expect(net.posts).toHaveLength(2));
    await act(async () => net.posts[1].respond(true));
    await act(async () => {
      await p;
    });
    expect(done).toBe(true);
    expect(value).toBe(true);
  });

  test('flushSaves right after an update includes that update', async () => {
    const { result, net } = await renderLoaded();
    let p!: Promise<boolean>;
    act(() => {
      result.current.updateDraft({ theme: red });
      p = result.current.flushSaves();
    });
    expect(net.posts).toHaveLength(1);
    expect(net.posts[0].body.theme).toEqual(red);
    await act(async () => net.posts[0].respond(true));
    await expect(p).resolves.toBe(true);
  });

  test('a failed save followed by flushSaves retries the latest draft once', async () => {
    const { result, net } = await renderLoaded();
    act(() => result.current.updateDraft({ theme: red }));
    await act(async () => net.posts[0].respond(false));
    let p!: Promise<boolean>;
    act(() => {
      p = result.current.flushSaves();
    });
    await waitFor(() => expect(net.posts).toHaveLength(2));
    expect(net.posts[1].body).toEqual(net.posts[0].body);
    await act(async () => net.posts[1].respond(true));
    await expect(p).resolves.toBe(true);
    expect(net.posts).toHaveLength(2);
  });

  test('a retry that fails too resolves false and does not retry again', async () => {
    const { result, net } = await renderLoaded();
    act(() => result.current.updateDraft({ theme: red }));
    await act(async () => net.posts[0].respond(false));
    let p!: Promise<boolean>;
    act(() => {
      p = result.current.flushSaves();
    });
    await waitFor(() => expect(net.posts).toHaveLength(2));
    await act(async () => net.posts[1].respond(false));
    await expect(p).resolves.toBe(false);
    expect(net.posts).toHaveLength(2);
  });

  test('an older failure followed by a newer success counts as success', async () => {
    const { result, net } = await renderLoaded();
    act(() => result.current.updateDraft({ theme: red }));
    act(() => result.current.updateDraft({ components: [hero('n', 'N')] }));
    let p!: Promise<boolean>;
    act(() => {
      p = result.current.flushSaves();
    });
    await act(async () => net.posts[0].respond(false));
    await waitFor(() => expect(net.posts).toHaveLength(2));
    await act(async () => net.posts[1].respond(true));
    await expect(p).resolves.toBe(true);
    expect(net.posts).toHaveLength(2);
  });

  test('resolves false if the key changes while waiting', async () => {
    const { result, net, rerender } = await renderLoaded('K1', { K1: loaded(), K2: loaded() });
    act(() => result.current.updateDraft({ theme: red }));
    let p!: Promise<boolean>;
    act(() => {
      p = result.current.flushSaves();
    });
    rerender({ k: 'K2' });
    await act(async () => net.posts[0].respond(true));
    await expect(p).resolves.toBe(false);
  });
});

describe('changing wallets', () => {
  test('changing wallets cancels unsent prior-wallet payloads and isolates late responses', async () => {
    const { result, net, rerender } = await renderLoaded('K1', {
      K1: loaded(),
      K2: loaded({ layout: [hero('k2', 'Two')] }),
    });
    act(() => result.current.updateDraft({ theme: red }));
    act(() => result.current.updateDraft({ components: [hero('p', 'Pending')] }));
    expect(net.posts).toHaveLength(1);
    rerender({ k: 'K2' });
    expect(result.current.isLoading).toBe(true);
    await waitFor(() => expect(result.current.isLoading).toBe(false));
    expect(result.current.components).toEqual([hero('k2', 'Two')]);
    expect(result.current.theme).toEqual(DEFAULT_THEME);
    await act(async () => net.posts[0].respond(true));
    // No pending K1 payload may be sent under K2's cookie.
    expect(net.posts).toHaveLength(1);
    expect(result.current.components).toEqual([hero('k2', 'Two')]);
    expect(result.current.theme).toEqual(DEFAULT_THEME);
    expect(result.current.saveError).toBeNull();
    await expect(result.current.flushSaves()).resolves.toBe(true);
  });

  test('a save in flight for the previous wallet does not block or affect the new wallet', async () => {
    const { result, net, rerender } = await renderLoaded('K1', { K1: loaded(), K2: loaded() });
    act(() => result.current.updateDraft({ theme: red }));
    rerender({ k: 'K2' });
    await waitFor(() => expect(result.current.isLoading).toBe(false));
    // K1 POST still in flight; K2 can save at once and flush ignores K1
    act(() => result.current.updateDraft({ components: [hero('q', 'Q')] }));
    expect(net.posts).toHaveLength(2);
    expect(net.posts[1].body.publicKey).toBe('K2');
    let p!: Promise<boolean>;
    act(() => {
      p = result.current.flushSaves();
    });
    await act(async () => net.posts[0].respond(false)); // K1 fails late
    await act(async () => net.posts[1].respond(true));
    await expect(p).resolves.toBe(true);
    expect(result.current.saveError).toBeNull();
  });

  test('reconnecting waits for an in-flight save but never sends canceled pending work', async () => {
    const { result, net, rerender } = await renderLoaded();
    const gets = () => net.fn.mock.calls.filter(([, init]) => init?.method !== 'POST').length;
    act(() => result.current.updateDraft({ theme: red }));
    act(() => result.current.updateDraft({ components: [hero('p', 'Pending')] }));
    rerender({ k: null });
    rerender({ k: 'K1' });
    expect(result.current.isLoading).toBe(true);
    await act(async () => {});
    expect(gets()).toBe(1);
    net.state.gets.K1 = loaded({ theme: red });
    await act(async () => net.posts[0].respond(true));
    await waitFor(() => expect(result.current.isLoading).toBe(false));
    expect(net.posts).toHaveLength(1);
    expect(gets()).toBe(2);
    expect(result.current.components).toEqual([hero('a', 'A')]);
    expect(result.current.theme).toEqual(red);
  });
});

describe('saveError', () => {
  test('a rejected save exposes the server\'s message in saveError, and the next success clears it', async () => {
    const { result, net } = await renderLoaded();
    expect(result.current.saveError).toBeNull();
    act(() => result.current.updateDraft({ theme: red }));
    await act(async () => net.posts[0].respond(false, 'Too many blocks'));
    expect(result.current.saveError).toBe('Too many blocks');
    act(() => result.current.updateDraft({ theme: DEFAULT_THEME }));
    await act(async () => net.posts[1].respond(true));
    expect(result.current.saveError).toBeNull();
  });

  test('a network failure or missing message gives the generic message', async () => {
    const { result, net } = await renderLoaded();
    act(() => result.current.updateDraft({ theme: red }));
    await act(async () => net.posts[0].fail());
    expect(result.current.saveError).toBe("Your latest changes couldn't be saved.");
    act(() => result.current.updateDraft({ theme: DEFAULT_THEME }));
    await act(async () => net.posts[1].respond(false));
    expect(result.current.saveError).toBe("Your latest changes couldn't be saved.");
  });

  test('flushSaves after a failure retries and clears saveError on success', async () => {
    const { result, net } = await renderLoaded();
    act(() => result.current.updateDraft({ theme: red }));
    await act(async () => net.posts[0].respond(false, 'nope'));
    let p!: Promise<boolean>;
    act(() => {
      p = result.current.flushSaves();
    });
    await waitFor(() => expect(net.posts).toHaveLength(2));
    await act(async () => net.posts[1].respond(true));
    await expect(p).resolves.toBe(true);
    expect(result.current.saveError).toBeNull();
  });
});

describe('refreshDraft', () => {
  test('unchanged when the server draft equals the rendered one, even for a sparse legacy draft', async () => {
    const legacy = { layout: [{ id: 'h', type: 'HERO', position: 0, props: { title: 'T' } }], theme: { primaryColor: '#111111' } };
    const { result } = await renderLoaded('K1', { K1: { ok: true, json: legacy } });
    await expect(result.current.refreshDraft()).resolves.toBe('unchanged');
  });

  test('changed when theme, components, pages or navigation differ, and swaps the draft in', async () => {
    const { result, net } = await renderLoaded();
    const variants: Record<string, unknown>[] = [
      { theme: { primaryColor: '#abcdef' } },
      { layout: [hero('x', 'X')] },
      { pages: [{ id: 'p1', title: 'P', slug: 'p', components: [] }] },
      { navigation: { style: 'navbar', brand: 'Br', links: [] } },
    ];
    for (const v of variants) {
      net.state.gets.K1 = loaded(v);
      await act(async () => {
        await expect(result.current.refreshDraft()).resolves.toBe('changed');
      });
      await expect(result.current.refreshDraft()).resolves.toBe('unchanged');
    }
    expect(result.current.navigation).toEqual({ style: 'navbar', brand: 'Br', links: [] });
  });

  test('failed when the refetch fails, leaving the draft alone', async () => {
    const { result, net } = await renderLoaded();
    net.state.gets.K1 = { ok: false };
    await expect(result.current.refreshDraft()).resolves.toBe('failed');
    expect(result.current.components).toEqual([hero('a', 'A')]);
  });

  test('failed without a successful load', async () => {
    mockFetch({ K1: { ok: false } });
    const { result } = renderHook(() => useStoreLayout('K1'));
    await waitFor(() => expect(result.current.loadError).toBe(true));
    await expect(result.current.refreshDraft()).resolves.toBe('failed');
  });
});

describe('beforeunload warning', () => {
  const fire = () => {
    const e = new Event('beforeunload', { cancelable: true });
    window.dispatchEvent(e);
    return e.defaultPrevented;
  };

  test('warns while a save is in flight or has failed, and not when everything is saved', async () => {
    const { result, net } = await renderLoaded();
    expect(fire()).toBe(false);
    act(() => result.current.updateDraft({ theme: red }));
    expect(fire()).toBe(true);
    await act(async () => net.posts[0].respond(false, 'nope'));
    expect(fire()).toBe(true);
    act(() => result.current.updateDraft({ theme: DEFAULT_THEME }));
    await act(async () => net.posts[1].respond(true));
    expect(fire()).toBe(false);
  });

  test('warns while a save is pending behind one in flight', async () => {
    const { result, net } = await renderLoaded();
    act(() => result.current.updateDraft({ theme: red }));
    act(() => result.current.updateDraft({ theme: DEFAULT_THEME }));
    await act(async () => net.posts[0].respond(true));
    expect(fire()).toBe(true);
    await act(async () => net.posts[1].respond(true));
    expect(fire()).toBe(false);
  });

  test('removes the listener on unmount', async () => {
    const { result, net, unmount } = await renderLoaded();
    act(() => result.current.updateDraft({ theme: red }));
    expect(net.posts).toHaveLength(1);
    expect(fire()).toBe(true);
    unmount();
    expect(fire()).toBe(false);
  });
});

describe('auto-save off', () => {
  async function renderManual(key = 'K1') {
    const net = mockFetch({ [key]: loaded() });
    const hook = renderHook(
      ({ autoSave }: { autoSave: boolean }) => useStoreLayout(key, { autoSave }),
      { initialProps: { autoSave: false } },
    );
    await waitFor(() => expect(hook.result.current.isLoading).toBe(false));
    return { net, ...hook };
  }

  test('edits update the draft and mark it unsaved, but send nothing', async () => {
    const { result, net } = await renderManual();
    expect(result.current.hasUnsavedChanges).toBe(false);
    act(() => result.current.updateDraft({ theme: red }));
    expect(result.current.theme).toEqual(red);
    expect(result.current.hasUnsavedChanges).toBe(true);
    expect(net.posts).toHaveLength(0);
  });

  test('flushSaves sends the latest draft once and clears the unsaved mark', async () => {
    const { result, net } = await renderManual();
    act(() => result.current.updateDraft({ theme: red }));
    act(() => result.current.updateDraft({ components: [hero('a', 'Edited')] }));
    let done: boolean | undefined;
    act(() => { void result.current.flushSaves().then((ok) => { done = ok; }); });
    expect(net.posts).toHaveLength(1);
    expect(net.posts[0].body.theme).toEqual(red);
    expect(net.posts[0].body.layout[0]).toMatchObject({ props: { title: 'Edited' } });
    expect(result.current.hasUnsavedChanges).toBe(false);
    await waitFor(() => expect(result.current.isSaving).toBe(true));
    await act(async () => net.posts[0].respond(true));
    await waitFor(() => expect(done).toBe(true));
    expect(result.current.isSaving).toBe(false);
  });

  test('flushSaves sends nothing when there is nothing unsaved', async () => {
    const { result, net } = await renderManual();
    await expect(result.current.flushSaves()).resolves.toBe(true);
    expect(net.posts).toHaveLength(0);
  });

  test('turning auto-save on sends the held-back edits', async () => {
    const { result, net, rerender } = await renderManual();
    act(() => result.current.updateDraft({ theme: red }));
    expect(net.posts).toHaveLength(0);
    rerender({ autoSave: true });
    await waitFor(() => expect(net.posts).toHaveLength(1));
    expect(net.posts[0].body.theme).toEqual(red);
    await act(async () => net.posts[0].respond(true));
    expect(result.current.hasUnsavedChanges).toBe(false);
  });

  test('warns before the tab closes while edits are unsaved', async () => {
    const { result, net } = await renderManual();
    const fire = () => {
      const e = new Event('beforeunload', { cancelable: true });
      window.dispatchEvent(e);
      return e.defaultPrevented;
    };
    expect(fire()).toBe(false);
    act(() => result.current.updateDraft({ theme: red }));
    expect(fire()).toBe(true);
    act(() => { void result.current.flushSaves(); });
    await act(async () => net.posts[0].respond(true));
    expect(fire()).toBe(false);
  });

  test('with the default (auto-save on) an edit is sent straight away and nothing is unsaved', async () => {
    const { result, net } = await renderLoaded();
    act(() => result.current.updateDraft({ theme: red }));
    expect(net.posts).toHaveLength(1);
    expect(result.current.hasUnsavedChanges).toBe(false);
  });
});

test('an expired save retains edits, stops queued writes and requires an explicit retry', async () => {
  const { result, net } = await renderLoaded();
  act(() => result.current.updateDraft({ theme: red }));
  act(() => result.current.updateDraft({ components: [hero('pending', 'Latest edit')] }));
  await act(async () => net.posts[0].respond(false, 'Verify your wallet to continue.', 401));
  expect(result.current.components).toEqual([hero('pending', 'Latest edit')]);
  expect(result.current.hasUnsavedChanges).toBe(true);
  expect(net.posts).toHaveLength(1);
  act(() => result.current.updateDraft({ components: [hero('new', 'Still editing')] }));
  expect(net.posts).toHaveLength(1);
  let flushed!: Promise<boolean>;
  act(() => { flushed = result.current.flushSaves(); });
  expect(net.posts).toHaveLength(2);
  expect(net.posts[1].body.layout).toEqual([hero('new', 'Still editing')]);
  await act(async () => net.posts[1].respond(true));
  await expect(flushed).resolves.toBe(true);
});

test('a late prior-wallet auth failure does not expire the new wallet UI', async () => {
  const expired = jest.fn(); window.addEventListener('sorocart-session-expired', expired);
  try {
    const { result, net, rerender } = await renderLoaded('K1', { K1: loaded(), K2: loaded() });
    act(() => result.current.updateDraft({ theme: red }));
    rerender({ k: 'K2' });
    await waitFor(() => expect(result.current.isLoading).toBe(false));
    await act(async () => net.posts[0].respond(false, 'Expired prior session', 401));
    expect(expired).not.toHaveBeenCalled();
    expect(result.current.saveError).toBeNull();
  } finally { window.removeEventListener('sorocart-session-expired', expired); }
});

test('unmount cancels unsent payloads behind an in-flight save', async () => {
  const { result, net, unmount } = await renderLoaded();
  act(() => result.current.updateDraft({ theme: red }));
  act(() => result.current.updateDraft({ components: [hero('pending', 'Never sent')] }));
  unmount();
  await act(async () => net.posts[0].respond(true));
  expect(net.posts).toHaveLength(1);
});
