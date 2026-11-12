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
