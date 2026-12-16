import { render } from '@testing-library/react';
import { Canvas } from '@/components/builder/Canvas';
import { createComponent, resolveLink } from '@/lib/storeContent';
import { THEME_PRESETS } from '@/lib/themePresets';
import type { StorePage } from '@/types/store';

// The canvas passes one base path to every block; each block builds page links as `${basePath}/${slug}`.
// The mock renders the link that base path gives, so the test sees what a block would build.
jest.mock('@/components/builder/ComponentRenderer', () => ({
  ComponentRenderer: ({ basePath, pages }: { basePath: string; pages: StorePage[] }) => {
    const link = resolveLink({ kind: 'page', pageId: pages[0].id }, pages, basePath);
    return <a data-testid="page-link" href={link?.href}>About</a>;
  },
}));

beforeAll(() => {
  Object.defineProperty(globalThis, 'crypto', { value: { randomUUID: () => 'new-id' }, configurable: true });
});

const renderWith = (handle?: string | null) => render(
  <Canvas
    publicKey="GABC"
    handle={handle}
    components={[createComponent('TEXT_BLOCK', 'b1', 0)]}
    onChange={jest.fn()}
    theme={THEME_PRESETS[0].theme}
    pages={[{ id: 'p-about', title: 'About', slug: 'about', components: [] }]}
    isLoading={false}
    products={[]}
    productsLoading={false}
  />,
);

const hrefs = (container: HTMLElement) => Array.from(container.querySelectorAll('[data-testid="page-link"]')).map((a) => a.getAttribute('href'));

test('before the store has a handle, page links never become protocol-relative (//slug) addresses', () => {
  const { container } = renderWith(null);
  expect(hrefs(container).length).toBeGreaterThan(0);
  for (const href of hrefs(container)) expect(href).toBe('#/about');
});

test('once the store has a handle, page links point at it', () => {
  const { container } = renderWith('cedar-goods');
  for (const href of hrefs(container)) expect(href).toBe('/s/cedar-goods/about');
});
