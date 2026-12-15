import { renderHook, waitFor } from '@testing-library/react';
import { usePublishedStore } from '@/hooks/usePublishedStore';

test('a legacy published layout is normalized', async () => {
  global.fetch = jest.fn(async () => ({
    ok: true,
    json: async () => ({
      layout: [
        { id: 'h', type: 'HERO', position: 0, props: { title: 'Old shop' } },
        { id: 'c', type: 'CONTACT_FORM', position: 1, props: {} },
      ],
      theme: {},
    }),
  })) as unknown as typeof fetch;
  const { result } = renderHook(() => usePublishedStore('K1'));
  await waitFor(() => expect(result.current.isLoading).toBe(false));
  expect(result.current.components[0].props).toEqual({
    title: 'Old shop',
    subtitle: '',
    buttonLabel: '',
    buttonLink: null,
    align: 'center',
  });
  expect(result.current.components[1].props).toEqual({ heading: 'Contact Us', intro: '' });
});

test('available follows the response: missing (an older or offline copy) is available, false is unavailable', async () => {
  const respond = (body: object) => { global.fetch = jest.fn(async () => ({ ok: true, json: async () => body })) as unknown as typeof fetch; };
  respond({ layout: [], theme: {} });
  const first = renderHook(() => usePublishedStore('K1'));
  await waitFor(() => expect(first.result.current.isLoading).toBe(false));
  expect(first.result.current.available).toBe(true);

  respond({ layout: [], theme: {}, available: false });
  const second = renderHook(() => usePublishedStore('K2'));
  await waitFor(() => expect(second.result.current.isLoading).toBe(false));
  expect(second.result.current.available).toBe(false);
});
