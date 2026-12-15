import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { EmailCodeForm } from '@/components/site/EmailCodeForm';

const reply = (status: number, body: unknown) => ({ ok: status < 400, status, json: async () => body });
let net: jest.Mock;
beforeEach(() => { net = jest.fn(async () => reply(200, { ok: true })); global.fetch = net; });

const posted = (call: number) => [net.mock.calls[call][0], JSON.parse(net.mock.calls[call][1].body)];

test('sends a code to the trimmed email, then signs in with the code', async () => {
  const onVerified = jest.fn();
  render(<EmailCodeForm onVerified={onVerified} />);
  await userEvent.type(screen.getByLabelText('Email address'), '  owner@example.com ');
  await userEvent.click(screen.getByRole('button', { name: 'Email me a code' }));
  expect(posted(0)).toEqual(['/api/auth/email/start', { email: 'owner@example.com' }]);
  const code = await screen.findByLabelText('Enter the 8-digit code we emailed to owner@example.com');
  expect(code).toHaveAttribute('autocomplete', 'one-time-code');
  await userEvent.type(code, '12345678');
  await userEvent.click(screen.getByRole('button', { name: 'Sign in' }));
  expect(posted(1)).toEqual(['/api/auth/email/verify', { code: '12345678' }]);
  expect(onVerified).toHaveBeenCalledTimes(1);
});

test('a server error is shown in an alert and the owner can retry', async () => {
  net.mockResolvedValueOnce(reply(429, { error: 'Too many code requests. Please wait before trying again.' }));
  render(<EmailCodeForm onVerified={jest.fn()} />);
  await userEvent.type(screen.getByLabelText('Email address'), 'owner@example.com');
  await userEvent.click(screen.getByRole('button', { name: 'Email me a code' }));
  expect(await screen.findByRole('alert')).toHaveTextContent('Too many code requests. Please wait before trying again.');
  await userEvent.click(screen.getByRole('button', { name: 'Email me a code' }));
  expect(await screen.findByLabelText(/Enter the 8-digit code/)).toBeInTheDocument();
  expect(screen.queryByRole('alert')).not.toBeInTheDocument();
});

test('Use a different email goes back to the email step', async () => {
  render(<EmailCodeForm onVerified={jest.fn()} />);
  await userEvent.type(screen.getByLabelText('Email address'), 'owner@example.com');
  await userEvent.click(screen.getByRole('button', { name: 'Email me a code' }));
  await userEvent.click(await screen.findByRole('button', { name: 'Use a different email' }));
  expect(screen.getByLabelText('Email address')).toHaveValue('owner@example.com');
});

test('custom routes and labels (the link form and the admin form)', async () => {
  const onVerified = jest.fn();
  render(<EmailCodeForm startPath="/api/account/email/start" verifyPath="/api/account/email/verify" emailLabel="Admin email address"
    codeLabel={() => 'Sign-in code'} verifyLabel="Add email" onVerified={onVerified} />);
  await userEvent.type(screen.getByLabelText('Admin email address'), 'owner@example.com');
  await userEvent.click(screen.getByRole('button', { name: 'Email me a code' }));
  await userEvent.type(await screen.findByLabelText('Sign-in code'), '12345678');
  await userEvent.click(screen.getByRole('button', { name: 'Add email' }));
  expect(net.mock.calls.map(([url]) => url)).toEqual(['/api/account/email/start', '/api/account/email/verify']);
  expect(onVerified).toHaveBeenCalled();
});

test('with a fixed email it sends the code there and never asks for another address', async () => {
  const onVerified = jest.fn();
  render(<EmailCodeForm email="owner@example.com" onVerified={onVerified} />);
  expect(screen.queryByLabelText('Email address')).not.toBeInTheDocument();
  expect(screen.getByText("We'll email a code to owner@example.com.")).toBeInTheDocument();
  await userEvent.click(screen.getByRole('button', { name: 'Email me a code' }));
  expect(posted(0)).toEqual(['/api/auth/email/start', { email: 'owner@example.com' }]);
  await userEvent.type(await screen.findByLabelText('Enter the 8-digit code we emailed to owner@example.com'), '12345678');
  expect(screen.queryByRole('button', { name: 'Use a different email' })).not.toBeInTheDocument();
  await userEvent.click(screen.getByRole('button', { name: 'Sign in' }));
  expect(onVerified).toHaveBeenCalledTimes(1);
});

test('adding an email names the account; signing in names none', async () => {
  const sent = () => net.mock.calls.map(([, init]) => new Headers(init.headers).get('X-SoroCart-Account'));
  const { unmount } = render(<EmailCodeForm accountId="acct-1" startPath="/api/account/email/start" verifyPath="/api/account/email/verify" onVerified={jest.fn()} />);
  await userEvent.type(screen.getByLabelText('Email address'), 'owner@example.com');
  await userEvent.click(screen.getByRole('button', { name: 'Email me a code' }));
  await userEvent.type(await screen.findByLabelText(/Enter the 8-digit code/), '12345678');
  await userEvent.click(screen.getByRole('button', { name: 'Sign in' }));
  expect(sent()).toEqual(['acct-1', 'acct-1']);
  unmount();
  net.mockClear();
  render(<EmailCodeForm onVerified={jest.fn()} />);
  await userEvent.type(screen.getByLabelText('Email address'), 'owner@example.com');
  await userEvent.click(screen.getByRole('button', { name: 'Email me a code' }));
  expect(sent()).toEqual([null]);
});
