import { act, renderHook } from '@testing-library/react';

// A controllable stand-in for zustand's persist API on useAuthStore.
let hydrated = false;
const listeners = new Set<() => void>();
const rehydrate = jest.fn((): Promise<void> | void => undefined);
const unsubscribe = jest.fn();

jest.mock('@/store/authStore', () => ({
  useAuthStore: {
    persist: {
      hasHydrated: () => hydrated,
      rehydrate: () => rehydrate(),
      onFinishHydration: (fn: () => void) => {
        listeners.add(fn);
        return () => {
          unsubscribe();
          listeners.delete(fn);
        };
      },
    },
  },
}));

// Imported after the mock so the hook sees the stand-in.
import { useAuthHydrated } from '@/hooks/useAuthHydrated';

const finish = () => {
  hydrated = true;
  listeners.forEach((fn) => fn());
};

beforeEach(() => {
  hydrated = false;
  listeners.clear();
  rehydrate.mockReset();
  rehydrate.mockImplementation(() => undefined);
  unsubscribe.mockReset();
});

test('returns false first, then true after the persisted state is read', () => {
  // An asynchronous read: still pending until the hydration event fires.
  rehydrate.mockImplementation(() => new Promise<void>(() => undefined));
  const values: boolean[] = [];
  const { result } = renderHook(() => {
    const v = useAuthHydrated();
    values.push(v);
    return v;
  });
  expect(values[0]).toBe(false);
  expect(result.current).toBe(false);
  act(() => finish());
  expect(result.current).toBe(true);
});

test('returns true immediately when the store has already hydrated', () => {
  hydrated = true;
  const { result } = renderHook(() => useAuthHydrated());
  expect(result.current).toBe(true);
});

test('rehydrate is called once', () => {
  const { rerender } = renderHook(() => useAuthHydrated());
  rerender();
  rerender();
  expect(rehydrate).toHaveBeenCalledTimes(1);
});

test('becomes true when the rehydrate promise settles, even without the hydration event', async () => {
  let settle: () => void = () => undefined;
  rehydrate.mockImplementation(() => new Promise<void>((resolve) => { settle = resolve; }));
  const { result } = renderHook(() => useAuthHydrated());
  expect(result.current).toBe(false);
  await act(async () => {
    settle();
    await Promise.resolve();
  });
  expect(result.current).toBe(true);
});

test('unsubscribes from the hydration event on unmount', () => {
  const { unmount } = renderHook(() => useAuthHydrated());
  expect(listeners.size).toBe(1);
  unmount();
  expect(unsubscribe).toHaveBeenCalledTimes(1);
  expect(listeners.size).toBe(0);
});

// Storage that cannot be read (blocked site data) makes zustand's rehydrate
// return undefined; a corrupt stored value ends in its catch. Neither fires
// the hydration event, but the read is over, so the page must not stay blank.
test('becomes true when rehydrate returns undefined and never fires the event', () => {
  rehydrate.mockImplementation(() => undefined);
  const { result } = renderHook(() => useAuthHydrated());
  expect(result.current).toBe(true);
});

test('becomes true when rehydrate throws, without throwing to React', () => {
  rehydrate.mockImplementation(() => {
    throw new Error('storage blocked');
  });
  const { result } = renderHook(() => useAuthHydrated());
  expect(result.current).toBe(true);
});

test('becomes true when rehydrate returns a thenable that rejects', async () => {
  const thenable = {
    then: (_ok: () => void, fail?: (e: unknown) => void) => {
      fail?.(new Error('bad JSON'));
      return thenable;
    },
  };
  rehydrate.mockImplementation(() => thenable as unknown as Promise<void>);
  const { result } = renderHook(() => useAuthHydrated());
  await act(async () => {
    await Promise.resolve();
  });
  expect(result.current).toBe(true);
});

test('becomes true when a rehydrate Promise rejects', async () => {
  rehydrate.mockImplementation(() => Promise.reject(new Error('read failed')));
  const { result } = renderHook(() => useAuthHydrated());
  await act(async () => {
    await Promise.resolve();
    await Promise.resolve();
  });
  expect(result.current).toBe(true);
});


test('storage unavailable at store creation leaves no persist API and still finishes', () => {
  const { useAuthStore } = jest.requireMock<{ useAuthStore: { persist: unknown } }>('@/store/authStore');
  const persistence = useAuthStore.persist;
  useAuthStore.persist = undefined;
  try {
    const { result } = renderHook(() => useAuthHydrated());
    expect(result.current).toBe(true);
  } finally {
    useAuthStore.persist = persistence;
  }
});
