import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { toast } from 'sonner';
import { PaymentSettingsCard } from '@/components/builder/PaymentSettingsCard';

jest.mock('sonner', () => ({ toast: Object.assign(jest.fn(), { success: jest.fn(), error: jest.fn() }) }));
const base = { settings: { address: 'GOWNERWALLET', isDefault: true, warnings: [] as string[] }, isLoading: false, error: null as string | null, hasWallet: true };
beforeEach(() => jest.clearAllMocks());

test("shows the address, says it is the account's wallet by default, and offers no reset", () => {
  render(<PaymentSettingsCard {...base} onSave={jest.fn()} />);
  expect(screen.getByRole('heading', { name: 'Payment settings' })).toBeInTheDocument();
  expect(screen.getByLabelText('Receiving address')).toHaveValue('GOWNERWALLET');
  expect(screen.getByText("This is your account's wallet.")).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: "Use my account's wallet" })).not.toBeInTheDocument();
});

test('saving a new address calls onSave with it, trimmed, and toasts', async () => {
  const onSave = jest.fn().mockResolvedValue(undefined);
  render(<PaymentSettingsCard {...base} onSave={onSave} />);
  const input = screen.getByLabelText('Receiving address');
  await userEvent.clear(input);
  await userEvent.type(input, '  GNEWADDRESS  ');
  await userEvent.click(screen.getByRole('button', { name: 'Save' }));
  expect(onSave).toHaveBeenCalledWith('GNEWADDRESS');
  expect(toast.success).toHaveBeenCalledWith('Payment address saved');
});

test('Save is disabled until the address changes', async () => {
  render(<PaymentSettingsCard {...base} onSave={jest.fn()} />);
  expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled();
  await userEvent.type(screen.getByLabelText('Receiving address'), 'X');
  expect(screen.getByRole('button', { name: 'Save' })).toBeEnabled();
});

test("a custom address can be reset to the account's wallet", async () => {
  const onSave = jest.fn().mockResolvedValue(undefined);
  render(<PaymentSettingsCard {...base} settings={{ address: 'GCUSTOM', isDefault: false, warnings: [] }} onSave={onSave} />);
  await userEvent.click(screen.getByRole('button', { name: "Use my account's wallet" }));
  expect(onSave).toHaveBeenCalledWith(null);
  expect(toast.success).toHaveBeenCalledWith('Payment address reset');
});

test('shows the warnings as text and the errors in an alert, and a failed save keeps the typed value', async () => {
  const onSave = jest.fn().mockRejectedValue(new Error('Enter a valid Stellar address (it starts with G).'));
  render(<PaymentSettingsCard {...base} settings={{ address: 'GOWNERWALLET', isDefault: true, warnings: ['This account has no USDC trustline, so it cannot receive USDC.'] }} onSave={onSave} />);
  expect(screen.getByText('This account has no USDC trustline, so it cannot receive USDC.')).toBeInTheDocument();
  const input = screen.getByLabelText('Receiving address');
  await userEvent.clear(input);
  await userEvent.type(input, 'nope');
  await userEvent.click(screen.getByRole('button', { name: 'Save' }));
  expect(await screen.findByRole('alert')).toHaveTextContent('Enter a valid Stellar address (it starts with G).');
  expect(input).toHaveValue('nope');
  expect(toast.success).not.toHaveBeenCalled();
});

test('loading and load-error states', () => {
  const { unmount } = render(<PaymentSettingsCard hasWallet settings={null} isLoading error={null} onSave={jest.fn()} />);
  expect(screen.getByRole('status')).toHaveTextContent('Loading payment settings');
  unmount();
  render(<PaymentSettingsCard hasWallet settings={null} isLoading={false} error="Couldn't load your payment settings." onSave={jest.fn()} />);
  expect(screen.getByRole('alert')).toHaveTextContent("Couldn't load your payment settings.");
});

test('with no wallet and no address it says so, and the owner can enter one', async () => {
  const onSave = jest.fn().mockResolvedValue(undefined);
  render(<PaymentSettingsCard {...base} hasWallet={false} settings={{ address: null, isDefault: true, warnings: [] }} onSave={onSave} />);
  expect(screen.getByLabelText('Receiving address')).toHaveValue('');
  expect(screen.getByText('No receiving address is set yet. Enter one here, or connect a wallet to your account.')).toBeInTheDocument();
  expect(screen.queryByText("This is your account's wallet.")).not.toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled();
  await userEvent.type(screen.getByLabelText('Receiving address'), 'GTYPED');
  await userEvent.click(screen.getByRole('button', { name: 'Save' }));
  expect(onSave).toHaveBeenCalledWith('GTYPED');
});

test('without a wallet a saved address offers no return to the account wallet', () => {
  render(<PaymentSettingsCard {...base} hasWallet={false} settings={{ address: 'GCUSTOM', isDefault: false, warnings: [] }} onSave={jest.fn()} />);
  expect(screen.queryByRole('button', { name: "Use my account's wallet" })).not.toBeInTheDocument();
});

test('holding payments is offered only where it is available, and stays switchable off when it is not', async () => {
  const onHold = jest.fn().mockResolvedValue(undefined);
  const card = (over: object) => <PaymentSettingsCard {...base} settings={{ ...base.settings, ...over }} onSave={jest.fn()} onHold={onHold} />;
  const { rerender } = render(card({ holdPayments: false, holdingAvailable: false }));
  expect(screen.queryByRole('checkbox')).not.toBeInTheDocument();
  rerender(card({ holdPayments: false, holdingAvailable: true }));
  await userEvent.click(screen.getByRole('checkbox', { name: 'Hold USDC payments until delivery' }));
  expect(onHold).toHaveBeenCalledWith(true);
  rerender(card({ holdPayments: true, holdingAvailable: false }));
  await userEvent.click(screen.getByRole('checkbox', { name: 'Hold USDC payments until delivery' }));
  expect(onHold).toHaveBeenLastCalledWith(false);
});
