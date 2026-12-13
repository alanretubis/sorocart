import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { toast } from 'sonner';
import { PublishPanel } from '@/components/builder/PublishPanel';
import { useStorePublish } from '@/hooks/useStorePublish';

jest.mock('sonner', () => ({ toast: { success: jest.fn() } }));
jest.mock('@/hooks/useStorePublish', () => ({ useStorePublish: jest.fn() }));

const mockHook = (over: Partial<ReturnType<typeof useStorePublish>> = {}) =>
  (useStorePublish as jest.Mock).mockReturnValue({
    publishedAt: null,
    isLoading: false,
    statusError: false,
    isPublishing: false,
    publish: jest.fn().mockResolvedValue(true),
    error: null,
    ...over,
  });

const renderPanel = (previewSlug?: string, handle: string | null = 'cedar-goods') =>
  render(<PublishPanel publicKey="GABC" handle={handle} flushDraft={jest.fn()} canPublish previewSlug={previewSlug} />);

beforeEach(() => {
  jest.clearAllMocks();
  mockHook();
});

test('Preview links to the store preview by default', () => {
  renderPanel();
  expect(screen.getByRole('link', { name: 'Preview' })).toHaveAttribute('href', '/s/cedar-goods/preview');
});

test('Preview links to the active page when previewSlug is set', () => {
  renderPanel('about');
  expect(screen.getByRole('link', { name: 'Preview' })).toHaveAttribute('href', '/s/cedar-goods/preview/about');
});

test('before the owner has a store (no handle) there is no Preview or Open store link', () => {
  mockHook({ publishedAt: '2026-01-01T00:00:00Z' });
  renderPanel(undefined, null);
  expect(screen.queryByRole('link', { name: 'Preview' })).not.toBeInTheDocument();
  expect(screen.queryByRole('link', { name: 'Open store' })).not.toBeInTheDocument();
});

test('Open store links to the published storefront in a new tab, even when editing another page', () => {
  mockHook({ publishedAt: '2026-01-01T00:00:00Z' });
  renderPanel('about');
  const link = screen.getByRole('link', { name: 'Open store' });
  expect(link).toHaveAttribute('href', '/s/cedar-goods');
  expect(link).toHaveAttribute('target', '_blank');
  expect(link).toHaveAttribute('rel', 'noopener noreferrer');
});

test.each([
  {},
  { isLoading: true, publishedAt: '2026-01-01T00:00:00Z' },
  { statusError: true, publishedAt: '2026-01-01T00:00:00Z' },
])('Open store is hidden until publication is confirmed (%j)', (state) => {
  mockHook(state);
  renderPanel();
  expect(screen.queryByRole('link', { name: 'Open store' })).not.toBeInTheDocument();
});

test('a successful publish shows a Store published toast', async () => {
  renderPanel();
  await userEvent.click(screen.getByRole('button', { name: 'Publish' }));
  expect(toast.success).toHaveBeenCalledWith('Store published');
});

test('a failed publish shows no toast', async () => {
  mockHook({ publish: jest.fn().mockResolvedValue(false) });
  renderPanel();
  await userEvent.click(screen.getByRole('button', { name: 'Publish' }));
  expect(toast.success).not.toHaveBeenCalled();
});

test('a publish error is shown in an alert', () => {
  mockHook({ error: 'Failed to publish store' });
  renderPanel();
  expect(screen.getByRole('alert')).toHaveTextContent('Failed to publish store');
});

test.each([
  ['published', { publishedAt: '2026-01-01T00:00:00Z' }, /Last published:/],
  ['unpublished', {}, /Not published yet/],
  ['status error', { statusError: true }, /check publish status/],
  ['loading', { isLoading: true }, /Checking publish status/],
])('publish status (%s) is visible text in a polite live region', (_n, over, text) => {
  mockHook(over);
  renderPanel();
  const status = screen.getByRole('status');
  expect(status).toHaveTextContent(text);
  expect(status).toHaveAttribute('aria-live', 'polite');
});

test('Publish is disabled while publishing', () => {
  mockHook({ isPublishing: true });
  renderPanel();
  expect(screen.getByRole('button', { name: 'Publishing...' })).toBeDisabled();
});
