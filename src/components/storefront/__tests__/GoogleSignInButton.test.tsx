import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { GoogleSignInButton } from '@/components/storefront/GoogleSignInButton';

test('is a button named "Sign in with Google" whose logo is hidden from assistive technology', () => {
  const { container } = render(<GoogleSignInButton onClick={jest.fn()} />);
  expect(screen.getByRole('button', { name: 'Sign in with Google' })).toBeEnabled();
  const logo = container.querySelector('svg');
  expect(logo).not.toBeNull();
  expect(logo).toHaveAttribute('aria-hidden', 'true');
});

test('calls onClick when pressed', async () => {
  const onClick = jest.fn();
  render(<GoogleSignInButton onClick={onClick} />);
  await userEvent.click(screen.getByRole('button', { name: 'Sign in with Google' }));
  expect(onClick).toHaveBeenCalledTimes(1);
});

test('while busy it says it is redirecting, is disabled and marked busy, and ignores clicks', async () => {
  const onClick = jest.fn();
  render(<GoogleSignInButton onClick={onClick} busy />);
  const button = screen.getByRole('button', { name: 'Redirecting to Google…' });
  expect(button).toBeDisabled();
  expect(button).toHaveAttribute('aria-busy', 'true');
  await userEvent.click(button);
  expect(onClick).not.toHaveBeenCalled();
});

test('uses fixed light colours so it reads the same on any store theme, and accepts extra classes', () => {
  render(<GoogleSignInButton onClick={jest.fn()} className="w-full" />);
  const button = screen.getByRole('button');
  expect(button).toHaveClass('bg-white', 'text-slate-900', 'w-full');
});

test('compact says "Sign in" on small screens but keeps the full name', () => {
  render(<GoogleSignInButton compact onClick={() => {}} />);
  const button = screen.getByRole('button', { name: 'Sign in with Google' });
  expect(button.querySelector('.sr-only')).toHaveTextContent('with Google');
});

test('compact and busy keeps the full busy name', () => {
  render(<GoogleSignInButton compact busy onClick={() => {}} />);
  expect(screen.getByRole('button', { name: 'Redirecting to Google…' })).toBeDisabled();
});
