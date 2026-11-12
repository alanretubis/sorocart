import { renderHook, act } from '@testing-library/react';
import { useWideLayout } from '@/hooks/useWideLayout';

type Listener = (event: { matches: boolean }) => void;

function mockMatchMedia(initial: boolean) {
  const listeners = new Set<Listener>();
  const mql = {
    matches: initial,
    addEventListener: jest.fn((_: string, l: Listener) => listeners.add(l)),
    removeEventListener: jest.fn((_: string, l: Listener) => listeners.delete(l)),
  };
  const matchMedia = jest.fn(() => mql);
  Object.defineProperty(window, 'matchMedia', { configurable: true, writable: true, value: matchMedia });
  return {
    mql,
    matchMedia,
    listeners,
    fire(matches: boolean) {
      mql.matches = matches;
      listeners.forEach((l) => l({ matches }));
    },
  };
}

afterEach(() => {
  delete (window as { matchMedia?: unknown }).matchMedia;
});

test('useWideLayout is false without matchMedia, true when the query matches, and follows a change event', () => {
  const none = renderHook(() => useWideLayout());
  expect(none.result.current).toBe(false);
  none.unmount();

  const wide = mockMatchMedia(true);
  const matching = renderHook(() => useWideLayout());
  expect(wide.matchMedia).toHaveBeenCalledWith('(min-width: 1280px)');
  expect(matching.result.current).toBe(true);
  matching.unmount();

  const media = mockMatchMedia(false);
  const { result } = renderHook(() => useWideLayout());
  expect(result.current).toBe(false);
  act(() => media.fire(true));
  expect(result.current).toBe(true);
  act(() => media.fire(false));
  expect(result.current).toBe(false);
});

test('useWideLayout removes its listener on unmount', () => {
  const media = mockMatchMedia(false);
  const { unmount } = renderHook(() => useWideLayout());
  expect(media.listeners.size).toBe(1);
  unmount();
  expect(media.mql.removeEventListener).toHaveBeenCalled();
  expect(media.listeners.size).toBe(0);
});
