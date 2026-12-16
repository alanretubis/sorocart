import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { toast } from 'sonner';
import { PublishPanel } from '@/components/builder/PublishPanel';
import { useStorePublish } from '@/hooks/useStorePublish';

jest.mock('sonner', () => ({ toast: { success: jest.fn() } }));
jest.mock('@/hooks/useStorePublish', () => ({ ...jest.requireActual('@/hooks/useStorePublish'), useStorePublish: jest.fn() }));
const mockLink = jest.fn();
let mockLinkState: { wallets: string[]; isLinking: boolean; error: string | null } = { wallets: ['Varial'], isLinking: false, error: null };
jest.mock('@/hooks/useStellarWallet', () => ({ useWalletLink: () => ({ link: mockLink, clearError: jest.fn(), ...mockLinkState }) }));

let mockManaged: string | null = null;
jest.mock('@/components/site/ManagedWalletButton', () => ({
  ManagedWalletButton: ({ onCreated }: { onCreated?: (wallet: string) => void }) => (mockManaged ? <button onClick={() => onCreated?.(mockManaged!)}>Create a wallet for me</button> : null),
}));

const mockHook = (over: Partial<ReturnType<typeof useStorePublish>> = {}) =>
  (useStorePublish as jest.Mock).mockReturnValue({
    publishedAt: null,
    isLoading: false,
    statusError: false,
    isPublishing: false,
    publish: jest.fn().mockResolvedValue(true),
    error: null,
    walletRequired: false,
    ...over,
  });

const renderPanel = (previewSlug?: string, handle: string | null = 'cedar-goods') =>
  render(<PublishPanel ownerKey="acct-1" handle={handle} flushDraft={jest.fn()} canPublish previewSlug={previewSlug} />);

beforeEach(() => {
  jest.clearAllMocks();
  mockManaged = null;
  mockLinkState = { wallets: ['Varial'], isLinking: false, error: null };
  mockHook();
});

test('a failed save says to try again, unless another account is signed in', () => {
  mockHook({ error: "Your latest changes couldn't be saved, so nothing was published." });
  const panel = (accountChanged: boolean) => <PublishPanel ownerKey="acct-1" handle={null} flushDraft={jest.fn()} canPublish accountChanged={accountChanged} />;
  const { rerender } = render(panel(false));
  expect(screen.getByRole('alert').textContent).toBe("Your latest changes couldn't be saved, so nothing was published. Please try again.");
  rerender(panel(true));
  expect(screen.getByRole('alert').textContent).toBe("Your latest changes couldn't be saved, so nothing was published.");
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

test('Publish does nothing while publishing, but keeps keyboard focus', async () => {
  const publish = jest.fn().mockResolvedValue(true);
  mockHook({ isPublishing: true, publish });
  renderPanel();
  const button = screen.getByRole('button', { name: 'Publishing...' });
  expect(button).toHaveAttribute('aria-disabled', 'true');
  expect(button).toBeEnabled();
  await userEvent.click(button);
  expect(publish).not.toHaveBeenCalled();
});

test('the store the first save created is passed on, so that publish carries on', () => {
  render(<PublishPanel ownerKey="acct-1" handle={null} flushDraft={jest.fn()} canPublish storeId={null} createdStoreId="s-new" />);
  expect(useStorePublish).toHaveBeenLastCalledWith('acct-1', expect.any(Function), null, 's-new');
});

const WALLET_STEP = 'Connect a wallet to publish';
const WALLET_TEXT = 'Payments for your stores go to this wallet. You connect it once for your account.';

test('a publish refused for want of a wallet opens the wallet step; connecting publishes again', async () => {
  const publish = jest.fn().mockResolvedValueOnce(false).mockResolvedValueOnce(true);
  mockHook({ publish });
  const view = renderPanel();
  await userEvent.click(screen.getByRole('button', { name: 'Publish' }));
  mockHook({ publish, walletRequired: true });
  view.rerender(<PublishPanel ownerKey="acct-1" handle="cedar-goods" flushDraft={jest.fn()} canPublish />);
  const step = await screen.findByRole('dialog', { name: WALLET_STEP });
  expect(step).toHaveTextContent(WALLET_TEXT);
  mockLink.mockResolvedValue('GLINKED');
  await userEvent.click(within(step).getByRole('button', { name: 'Connect wallet' }));
  expect(mockLink).toHaveBeenCalledWith('Varial');
  expect(publish).toHaveBeenCalledTimes(2);
  expect(toast.success).toHaveBeenCalledWith('Store published');
});

test('creating a wallet in the wallet step publishes again', async () => {
  const publish = jest.fn().mockResolvedValue(true);
  mockManaged = 'GNEW';
  mockHook({ publish, walletRequired: true });
  renderPanel();
  const step = await screen.findByRole('dialog', { name: WALLET_STEP });
  await userEvent.click(within(step).getByRole('button', { name: 'Create a wallet for me' }));
  expect(publish).toHaveBeenCalledTimes(1);
  expect(mockLink).not.toHaveBeenCalled();
  expect(toast.success).toHaveBeenCalledWith('Store published');
});

test('a link conflict stays in the wallet step with its copy and nothing is published', async () => {
  const publish = jest.fn().mockResolvedValue(false);
  mockHook({ publish, walletRequired: true });
  mockLinkState = { ...mockLinkState, error: 'This wallet is linked to another SoroCart account. Sign in with it instead.' };
  renderPanel();
  const step = await screen.findByRole('dialog', { name: WALLET_STEP });
  expect(within(step).getByRole('alert')).toHaveTextContent('This wallet is linked to another SoroCart account. Sign in with it instead.');
  mockLink.mockResolvedValue(null);
  await userEvent.click(within(step).getByRole('button', { name: 'Connect wallet' }));
  expect(publish).not.toHaveBeenCalled();
});

test('with several wallets the step offers one button per wallet', async () => {
  mockHook({ walletRequired: true });
  mockLinkState = { ...mockLinkState, wallets: ['Varial', 'Hana'] };
  renderPanel();
  const step = await screen.findByRole('dialog', { name: WALLET_STEP });
  mockLink.mockResolvedValue(null);
  await userEvent.click(within(step).getByRole('button', { name: 'Connect with Hana' }));
  expect(mockLink).toHaveBeenCalledWith('Hana');
});

test('closing the wallet step returns focus to the Publish button', async () => {
  mockHook({ walletRequired: true });
  renderPanel();
  const step = await screen.findByRole('dialog', { name: WALLET_STEP });
  await userEvent.click(within(step).getByRole('button', { name: 'Not now' }));
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Publish' })).toHaveFocus();
});
