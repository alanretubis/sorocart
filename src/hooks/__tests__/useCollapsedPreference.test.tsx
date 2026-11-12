import { renderHook, act } from '@testing-library/react';
import { useCollapsedPreference } from '@/hooks/useCollapsedPreference';

const KEY = 'sorocart-test-collapsed';

beforeEach(() => window.localStorage.clear());

test('starts open when nothing is stored', () => {
  const { result } = renderHook(() => useCollapsedPreference(KEY));
  expect(result.current[0]).toBe(false);
});

test('collapsing is remembered by the next mount, and so is opening again', () => {
  const first = renderHook(() => useCollapsedPreference(KEY));
  act(() => first.result.current[1](true));
  expect(window.localStorage.getItem(KEY)).toBe('true');
  first.unmount();
  const second = renderHook(() => useCollapsedPreference(KEY));
  expect(second.result.current[0]).toBe(true);
  act(() => second.result.current[1](false));
  second.unmount();
  const third = renderHook(() => useCollapsedPreference(KEY));
  expect(third.result.current[0]).toBe(false);
});

test('any stored value other than "true" means open', () => {
  window.localStorage.setItem(KEY, 'yes');
  const { result } = renderHook(() => useCollapsedPreference(KEY));
  expect(result.current[0]).toBe(false);
});

test('still works for the page when storage throws', () => {
  const spy = jest.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
    throw new Error('blocked');
  });
  const { result } = renderHook(() => useCollapsedPreference(KEY));
  act(() => result.current[1](true));
  expect(result.current[0]).toBe(true);
  spy.mockRestore();
});

test('keys are independent', () => {
  window.localStorage.setItem(KEY, 'true');
  const { result } = renderHook(() => useCollapsedPreference('sorocart-other'));
  expect(result.current[0]).toBe(false);
});
