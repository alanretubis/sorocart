import { act, renderHook } from '@testing-library/react';
import { useVisiblePoll } from '@/hooks/useVisiblePoll';

let visibility: DocumentVisibilityState = 'visible';
beforeAll(() => {
  Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => visibility });
});
beforeEach(() => { visibility = 'visible'; jest.useFakeTimers(); });
afterEach(() => { jest.useRealTimers(); });

test('runs every interval while the page is visible', () => {
  const fn = jest.fn();
  renderHook(() => useVisiblePoll(fn, 30_000, true));
  expect(fn).not.toHaveBeenCalled();
  act(() => { jest.advanceTimersByTime(30_000); });
  expect(fn).toHaveBeenCalledTimes(1);
  act(() => { jest.advanceTimersByTime(60_000); });
  expect(fn).toHaveBeenCalledTimes(3);
});

test('does nothing while the page is hidden, and runs again once visible', () => {
  const fn = jest.fn();
  renderHook(() => useVisiblePoll(fn, 30_000, true));
  visibility = 'hidden';
  act(() => { jest.advanceTimersByTime(90_000); });
  act(() => { window.dispatchEvent(new Event('focus')); });
  expect(fn).not.toHaveBeenCalled();
  visibility = 'visible';
  act(() => { jest.advanceTimersByTime(30_000); });
  expect(fn).toHaveBeenCalledTimes(1);
});

test('runs on window focus', () => {
  const fn = jest.fn();
  renderHook(() => useVisiblePoll(fn, 30_000, true));
  act(() => { window.dispatchEvent(new Event('focus')); });
  expect(fn).toHaveBeenCalledTimes(1);
});

test('does nothing when disabled, and stops on unmount', () => {
  const fn = jest.fn();
  const { rerender, unmount } = renderHook(({ on }) => useVisiblePoll(fn, 30_000, on), { initialProps: { on: false } });
  act(() => { jest.advanceTimersByTime(60_000); window.dispatchEvent(new Event('focus')); });
  expect(fn).not.toHaveBeenCalled();
  rerender({ on: true });
  act(() => { jest.advanceTimersByTime(30_000); });
  expect(fn).toHaveBeenCalledTimes(1);
  unmount();
  act(() => { jest.advanceTimersByTime(60_000); window.dispatchEvent(new Event('focus')); });
  expect(fn).toHaveBeenCalledTimes(1);
});

test('always calls the latest function without restarting the timer', () => {
  const first = jest.fn();
  const second = jest.fn();
  const { rerender } = renderHook(({ fn }) => useVisiblePoll(fn, 30_000, true), { initialProps: { fn: first } });
  act(() => { jest.advanceTimersByTime(20_000); });
  rerender({ fn: second });
  act(() => { jest.advanceTimersByTime(10_000); });
  expect(first).not.toHaveBeenCalled();
  expect(second).toHaveBeenCalledTimes(1);
});
