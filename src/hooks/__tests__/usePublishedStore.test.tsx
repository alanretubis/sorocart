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
