import { render, screen } from '@testing-library/react';
import { PublishPanel } from '@/components/builder/PublishPanel';

jest.mock('@/hooks/useStorePublish', () => ({
  useStorePublish: () => ({ publishedAt: null, isLoading: false, statusError: false, isPublishing: false, publish: jest.fn(), error: null }),
}));

const renderPanel = (previewSlug?: string) =>
  render(<PublishPanel publicKey="GABC" flushDraft={jest.fn()} canPublish previewSlug={previewSlug} />);

test('Preview links to the store preview by default', () => {
  renderPanel();
  expect(screen.getByRole('link', { name: 'Preview' })).toHaveAttribute('href', '/store/GABC/preview');
});

test('Preview links to the active page when previewSlug is set', () => {
  renderPanel('about');
  expect(screen.getByRole('link', { name: 'Preview' })).toHaveAttribute('href', '/store/GABC/preview/about');
});
