import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import OrdersPage from '@/app/orders/page';
import type { UseOrdersResult } from '@/hooks/useOrders';

// The selected store: none chosen in the URL, the first store (null here: the hooks are mocked).
const mockRefresh = jest.fn();
let mockLoadFailed = false;
jest.mock('@/hooks/useSelectedStore', () => ({
  ...jest.requireActual('@/hooks/useSelectedStore'),
  useSelectedStore: () => ({ storeId: null, requestedId: null, stores: [], limit: 1, ready: true, notFound: false, loadFailed: mockLoadFailed, select: jest.fn(), refresh: mockRefresh }),
}));

let mockPublicKey: string | null = 'GORDERSPAGE' + 'A'.repeat(45);
jest.mock('@/store/authStore', () => {
  // A wallet account whose id is its address, so the hooks' account key reads as the wallet.
  const state = () => ({ publicKey: mockPublicKey, isConnected: mockPublicKey !== null, account: mockPublicKey === null ? null : { id: mockPublicKey, email: null, wallet: mockPublicKey, method: 'WALLET', google: false } });
  return { useAuthStore: Object.assign(state, { persist: { rehydrate: () => undefined } }) };
});
jest.mock('@/hooks/useStellarWallet', () => ({
  useWalletLink: () => ({ link: jest.fn(), wallets: ['Varial'], isLinking: false, error: null, clearError: jest.fn() }),
  useStellarWallet: () => ({ connectFreighter: jest.fn(), handleDisconnect: jest.fn(), isLoading: false, error: null, sessionReady: true, needsVerification: false }),
}));
let mockHydrated = true;
jest.mock('@/hooks/useAuthHydrated', () => ({ useAuthHydrated: () => mockHydrated }));
const mockUseOrders = jest.fn();
const mockUsePaymentSettings = jest.fn();
jest.mock('@/hooks/usePaymentSettings', () => ({ usePaymentSettings: (key: string | null) => mockUsePaymentSettings(key) }));
jest.mock('@/hooks/useOrders', () => ({ useOrders: (key: string | null) => mockUseOrders(key) }));
let mockSearch = '';
jest.mock('next/navigation', () => ({ useSearchParams: () => new URLSearchParams(mockSearch), usePathname: () => '/orders', useRouter: () => ({ replace: jest.fn(), push: jest.fn() }) }));

const hook = (over: Partial<UseOrdersResult> = {}): UseOrdersResult => ({
  orders: [{ number: 4, status: 'PENDING', createdAt: '2026-11-17T01:00:00.000Z', assetCode: 'XLM', total: '5.00', subtotal: '5.00', discount: null, name: 'Ann', email: 'a@b.co', phone: '+63 917 123 4567', address: '1 St', location: null, extraTxHashes: [], payable: false, paymentStatus: 'UNPAID', paidAt: null, paidTxHash: null, issue: null, items: [{ name: 'Mug', quantity: 2, unitPrice: '2.50', lineTotal: '5.00' }] }],
  pendingCount: 1, truncated: false, issueCount: 0, unreadIssueCount: 0, isLoading: false, error: null, fulfill: jest.fn(), cancel: jest.fn(), markIssueRead: jest.fn(), ...over,
});

beforeEach(() => {
  mockSearch = '';
  mockPublicKey = 'GORDERSPAGE' + 'A'.repeat(45);
  mockHydrated = true;
  mockLoadFailed = false;
  mockUseOrders.mockReset().mockReturnValue(hook());
  mockUsePaymentSettings.mockReset().mockReturnValue({ settings: { address: 'GADDR', isDefault: true, warnings: [] }, isLoading: false, error: null, save: jest.fn() });
});

test('a connected owner sees the heading, the back link and their orders, loaded for their wallet only', () => {
  render(<OrdersPage />);
  expect(screen.getByRole('heading', { level: 1, name: 'Orders' })).toBeInTheDocument();
  expect(screen.getByRole('link', { name: 'Back to builder' })).toHaveAttribute('href', '/');
  expect(screen.getByRole('heading', { name: 'Order #4' })).toBeInTheDocument();
  expect(mockUseOrders).toHaveBeenLastCalledWith('GORDERSPAGE' + 'A'.repeat(45));
});

test('signed out shows the connect message, no orders, and loads nothing', () => {
  mockPublicKey = null;
  render(<OrdersPage />);
  expect(screen.getByText('Sign in to see your orders.')).toBeInTheDocument();
  expect(screen.queryByRole('heading', { name: 'Order #4' })).not.toBeInTheDocument();
  expect(mockUseOrders).toHaveBeenLastCalledWith(null);
});

test('while hydrating nothing is shown and nothing is loaded', () => {
  mockHydrated = false;
  render(<OrdersPage />);
  expect(screen.queryByRole('heading', { level: 1, name: 'Orders' })).not.toBeInTheDocument();
  expect(mockUseOrders).toHaveBeenLastCalledWith(null);
});

test('a load error is shown in an alert', () => {
  mockUseOrders.mockReturnValue(hook({ orders: [], error: "Couldn't load your orders." }));
  render(<OrdersPage />);
  expect(screen.getByRole('alert')).toHaveTextContent("Couldn't load your orders.");
});

test('the owner opens payment settings from the header', async () => {
  render(<OrdersPage />);
  expect(screen.queryByRole('heading', { name: 'Payment settings' })).not.toBeInTheDocument();
  await userEvent.click(screen.getByRole('button', { name: 'Payment settings' }));
  expect(screen.getByRole('heading', { name: 'Payment settings' })).toBeInTheDocument();
  expect(mockUsePaymentSettings).toHaveBeenLastCalledWith('GORDERSPAGE' + 'A'.repeat(45));
});

test('signed out, no payment settings are shown or loaded', () => {
  mockPublicKey = null;
  render(<OrdersPage />);
  expect(screen.queryByRole('heading', { name: 'Payment settings' })).not.toBeInTheDocument();
  expect(mockUsePaymentSettings).toHaveBeenLastCalledWith(null);
});

describe('the Issues filter from the link', () => {
  const withIssue = () => hook({ orders: [
    { ...hook().orders[0], number: 5, issue: { status: 'OPEN', closeReason: null, reason: 'REFUND', unread: true } },
    hook().orders[0],
  ] });
  test('?filter=issues starts on Issues', () => {
    mockSearch = 'filter=issues';
    mockUseOrders.mockReturnValue(withIssue());
    render(<OrdersPage />);
    expect(screen.getByRole('button', { name: 'Issues (1)' })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByRole('heading', { name: 'Order #5' })).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Order #4' })).not.toBeInTheDocument();
  });
  test('without it the list starts on All', () => {
    mockUseOrders.mockReturnValue(withIssue());
    render(<OrdersPage />);
    expect(screen.getByRole('button', { name: 'All (2)' })).toHaveAttribute('aria-pressed', 'true');
  });
  test('opening a thread marks the order read through useOrders', async () => {
    const markIssueRead = jest.fn();
    mockUseOrders.mockReturnValue({ ...withIssue(), markIssueRead });
    global.fetch = jest.fn(() => Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve({ issues: [], canOpen: false, shopperName: 'Ann' }) } as Response));
    render(<OrdersPage />);
    await userEvent.click(screen.getByRole('button', { name: 'View order #5' }));
    await userEvent.click(screen.getByRole('button', { name: 'Show conversation' }));
    await waitFor(() => expect(markIssueRead).toHaveBeenCalledWith(5));
  });
});

test('when the stores cannot be loaded it says so with a retry, and loads and shows no orders', async () => {
  mockLoadFailed = true;
  render(<OrdersPage />);
  expect(screen.getByRole('alert')).toHaveTextContent("We couldn't load your stores.");
  expect(screen.queryByRole('heading', { name: 'Order #4' })).not.toBeInTheDocument();
  expect(mockUseOrders).toHaveBeenLastCalledWith(null);
  await userEvent.click(screen.getByRole('button', { name: 'Try again' }));
  expect(mockRefresh).toHaveBeenCalled();
});
