import { renderHook, act } from '@testing-library/react';
import { SIDEBAR_COLLAPSED_STORAGE_KEY, useSidebarCollapsedPreference } from '@/hooks/useSidebarCollapsedPreference';

beforeEach(() => window.localStorage.clear());

test('starts open when nothing is stored', () => {
  const { result } = renderHook(() => useSidebarCollapsedPreference());
  expect(result.current[0]).toBe(false);
});

test('collapsing is remembered by the next mount, and so is opening again', () => {
  const first = renderHook(() => useSidebarCollapsedPreference());
  act(() => first.result.current[1](true));
  expect(window.localStorage.getItem(SIDEBAR_COLLAPSED_STORAGE_KEY)).toBe('true');
  first.unmount();
  const second = renderHook(() => useSidebarCollapsedPreference());
  expect(second.result.current[0]).toBe(true);
  act(() => second.result.current[1](false));
  second.unmount();
  const third = renderHook(() => useSidebarCollapsedPreference());
  expect(third.result.current[0]).toBe(false);
});

test('any stored value other than "true" means open', () => {
  window.localStorage.setItem(SIDEBAR_COLLAPSED_STORAGE_KEY, 'yes');
  const { result } = renderHook(() => useSidebarCollapsedPreference());
  expect(result.current[0]).toBe(false);
});

test('still works for the page when storage throws', () => {
  const spy = jest.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
    throw new Error('blocked');
  });
  const { result } = renderHook(() => useSidebarCollapsedPreference());
  act(() => result.current[1](true));
  expect(result.current[0]).toBe(true);
  spy.mockRestore();
});
