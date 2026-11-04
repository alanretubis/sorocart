import { renderHook, act, waitFor } from '@testing-library/react';
import { useStoreLayout, DEFAULT_THEME } from '@/hooks/useStoreLayout';
import { StoreComponent, StoreTheme } from '@/types/store';

interface PostCall {
  body: {
    publicKey: string;
    layout: StoreComponent[];
    theme: StoreTheme;
    pages: unknown[];
    navigation: unknown;
  };
  respond: (ok: boolean) => void;
}

type GetResult = { ok: boolean; json?: unknown };

// Controllable fetch: GETs answer from `gets[publicKey]`; POSTs are held until
// the test responds (or answered immediately when `autoPost` is set).
function mockFetch(gets: Record<string, GetResult>) {
  const posts: PostCall[] = [];
  const state = { autoPost: false, gets };
  const fn = jest.fn(async (url: string, init?: RequestInit) => {
    if (init?.method === 'POST') {
      return new Promise<Response>((resolve) => {
        const call: PostCall = {
          body: JSON.parse(init.body as string),
          respond: (ok) => resolve({ ok, status: ok ? 200 : 500, json: async () => ({}) } as Response),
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

  test('a legacy layout loads with normalized props and the save keeps the title', async () => {
    const legacy = {
      layout: [
        { id: 'h', type: 'HERO', position: 0, props: { title: 'My Shop' } },
        { id: 'c', type: 'CONTACT_FORM', position: 1, props: {} },
      ],
      theme: {},
    };
    const { result, net } = await renderLoaded('K1', { K1: { ok: true, json: legacy } });
    expect(result.current.components[0]).toEqual(hero('h', 'My Shop'));
    expect(result.current.components[1].props).toEqual({ heading: 'Contact Us', intro: '' });
    expect(result.current.pages).toEqual([]);
    expect(result.current.navigation).toBeNull();
    act(() => result.current.updateDraft({ theme: red }));
    expect(net.posts[0].body.layout[0]).toEqual(hero('h', 'My Shop'));
    expect(net.posts[0].body.pages).toEqual([]);
    expect(net.posts[0].body.navigation).toBeNull();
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
  test('changing publicKey drops the previous wallet\'s draft and pending save', async () => {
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
    await act(async () => {});
    // the pending payload for K1 was never sent
    expect(net.posts).toHaveLength(1);
    expect(result.current.components).toEqual([hero('k2', 'Two')]);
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
