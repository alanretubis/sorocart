import { render, screen } from '@testing-library/react';
import { StoreUnavailable } from '@/components/storefront/StoreUnavailable';

test('shows only the neutral copy, with no billing words', () => {
  const { container } = render(<StoreUnavailable />);
  // The service worker recognizes this page by the marker and never saves it (src/pwa/storefront.ts).
  expect(screen.getByRole('main')).toHaveAttribute('data-store-unavailable');
  expect(screen.getByRole('heading', { level: 1, name: 'This store is temporarily unavailable.' })).toBeInTheDocument();
  expect(container.textContent).toBe('This store is temporarily unavailable.');
});
