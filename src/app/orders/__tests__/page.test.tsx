import { render, screen } from '@testing-library/react';
import OrdersPage from '@/app/orders/page';
import type { UseOrdersResult } from '@/hooks/useOrders';

let mockPublicKey: string | null = 'GORDERSPAGE' + 'A'.repeat(45);
jest.mock('@/store/authStore', () => {
  const state = () => ({ publicKey: mockPublicKey, isConnected: mockPublicKey !== null });
  return { useAuthStore: Object.assign(state, { persist: { rehydrate: () => undefined } }) };
});
jest.mock('@/hooks/useStellarWallet', () => ({
  useStellarWallet: () => ({ connectFreighter: jest.fn(), handleDisconnect: jest.fn(), isLoading: false, error: null, sessionReady: true, needsVerification: false }),
}));
let mockHydrated = true;
jest.mock('@/hooks/useAuthHydrated', () => ({ useAuthHydrated: () => mockHydrated }));
const mockUseOrders = jest.fn();
const mockUsePaymentSettings = jest.fn();
jest.mock('@/hooks/usePaymentSettings', () => ({ usePaymentSettings: (key: string | null) => mockUsePaymentSettings(key) }));
jest.mock('@/hooks/useOrders', () => ({ useOrders: (key: string | null) => mockUseOrders(key) }));

const hook = (over: Partial<UseOrdersResult> = {}): UseOrdersResult => ({
  orders: [{ number: 4, status: 'PENDING', createdAt: '2026-11-17T01:00:00.000Z', assetCode: 'XLM', total: '5.00', subtotal: '5.00', discount: null, name: 'Ann', email: 'a@b.co', phone: '+63 917 123 4567', address: '1 St', location: null, extraTxHashes: [], payable: false, paymentStatus: 'UNPAID', paidAt: null, paidTxHash: null, issue: null, items: [{ name: 'Mug', quantity: 2, unitPrice: '2.50', lineTotal: '5.00' }] }],
  pendingCount: 1, truncated: false, isLoading: false, error: null, fulfill: jest.fn(), cancel: jest.fn(), ...over,
});

beforeEach(() => {
  mockPublicKey = 'GORDERSPAGE' + 'A'.repeat(45);
  mockHydrated = true;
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
  expect(screen.getByText('Connect your wallet to see your orders.')).toBeInTheDocument();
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

test('the payment settings card shows above the orders for a connected owner, loaded for their wallet only', () => {
  render(<OrdersPage />);
  expect(screen.getByRole('heading', { name: 'Payment settings' })).toBeInTheDocument();
  expect(mockUsePaymentSettings).toHaveBeenLastCalledWith('GORDERSPAGE' + 'A'.repeat(45));
});

test('signed out, no payment settings are shown or loaded', () => {
  mockPublicKey = null;
  render(<OrdersPage />);
  expect(screen.queryByRole('heading', { name: 'Payment settings' })).not.toBeInTheDocument();
  expect(mockUsePaymentSettings).toHaveBeenLastCalledWith(null);
});
