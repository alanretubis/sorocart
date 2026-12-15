import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { AccountNotice, accountNotice } from '@/components/site/AccountNotice';

let mockParams = new URLSearchParams();
const mockReplace = jest.fn();
jest.mock('next/navigation', () => ({ useSearchParams: () => mockParams, usePathname: () => '/', useRouter: () => ({ replace: mockReplace }) }));

beforeEach(() => { mockReplace.mockReset(); mockParams = new URLSearchParams(); });

test.each([
  ['signin=failed', "We couldn't sign you in. Please try again.", true],
  ['account=linked', 'Google is now connected to your account.', false],
  ['account=email-mismatch', 'Use the Google account for your SoroCart email.', true],
  ['account=email-taken', 'This email is already used by another SoroCart account.', true],
  ['account=changed', "You are now signed in to a different account, so Google wasn't connected.", true],
])('%s has its message', (query, text, problem) => {
  expect(accountNotice(new URLSearchParams(query), false)).toEqual({ text, problem });
});

test('no or unknown result has no message', () => {
  expect(accountNotice(new URLSearchParams(''), false)).toBeNull();
  expect(accountNotice(new URLSearchParams('account=other'), true)).toBeNull();
});

test('a problem is an alert; the query is removed (other parameters kept) and the notice can be dismissed', async () => {
  mockParams = new URLSearchParams('store=s-1&account=email-taken');
  render(<AccountNotice signedIn />);
  expect(screen.getByRole('alert')).toHaveTextContent('This email is already used by another SoroCart account.');
  expect(mockReplace).toHaveBeenCalledWith('/?store=s-1', { scroll: false });
  await userEvent.click(screen.getByRole('button', { name: 'Dismiss' }));
  expect(screen.queryByRole('alert')).not.toBeInTheDocument();
});

test('a success is a status message', () => {
  mockParams = new URLSearchParams('account=linked');
  render(<AccountNotice signedIn />);
  expect(screen.getByRole('status')).toHaveTextContent('Google is now connected to your account.');
  expect(mockReplace).toHaveBeenCalledWith('/', { scroll: false });
});

test('nothing renders without a result', () => {
  const { container } = render(<AccountNotice signedIn />);
  expect(container).toBeEmptyDOMElement();
  expect(mockReplace).not.toHaveBeenCalled();
});

test('a failed Google link tells a signed-in owner about Google, not about signing in', () => {
  mockParams = new URLSearchParams('signin=failed');
  render(<AccountNotice signedIn />);
  expect(screen.getByRole('alert')).toHaveTextContent("We couldn't connect Google. Please try again.");
});
