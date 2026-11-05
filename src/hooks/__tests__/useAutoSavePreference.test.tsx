import { renderHook, act } from '@testing-library/react';
import { AUTO_SAVE_STORAGE_KEY, useAutoSavePreference } from '@/hooks/useAutoSavePreference';

beforeEach(() => window.localStorage.clear());

test('is off when nothing is stored', () => {
  const { result } = renderHook(() => useAutoSavePreference());
  expect(result.current[0]).toBe(false);
});

test('turning it on is remembered by the next mount', () => {
  const first = renderHook(() => useAutoSavePreference());
  act(() => first.result.current[1](true));
  expect(window.localStorage.getItem(AUTO_SAVE_STORAGE_KEY)).toBe('true');
  first.unmount();
  const second = renderHook(() => useAutoSavePreference());
  expect(second.result.current[0]).toBe(true);
});

test('any stored value other than "true" means off', () => {
  window.localStorage.setItem(AUTO_SAVE_STORAGE_KEY, 'yes');
  const { result } = renderHook(() => useAutoSavePreference());
  expect(result.current[0]).toBe(false);
});

test('still works for the page when storage throws', () => {
  const spy = jest.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('blocked'); });
  const { result } = renderHook(() => useAutoSavePreference());
  act(() => result.current[1](true));
  expect(result.current[0]).toBe(true);
  spy.mockRestore();
});
