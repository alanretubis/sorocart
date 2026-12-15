import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { LoadFailed } from '@/components/builder/LoadFailed';

test('a retry shows it is busy, keeps focus, and announces a repeated failure', async () => {
  let finish!: () => void;
  const onRetry = jest.fn(() => new Promise<void>((resolve) => { finish = resolve; }));
  render(<LoadFailed what="stores" onRetry={onRetry} />);
  expect(screen.getByRole('alert')).toHaveTextContent("We couldn't load your stores.Nothing has been changed.");
  await userEvent.click(screen.getByRole('button', { name: 'Try again' }));
  const busy = screen.getByRole('button', { name: 'Trying again…' });
  expect(busy).toHaveAttribute('aria-disabled', 'true');
  expect(busy).toHaveFocus();
  await userEvent.click(busy);
  expect(onRetry).toHaveBeenCalledTimes(1);
  await act(async () => finish());
  expect(screen.getByRole('alert')).toHaveTextContent("That didn't work. Check your connection and try again.");
  expect(screen.getByRole('button', { name: 'Try again' })).toHaveFocus();
  // The line goes while it loads, so the alert says it again if that fails too.
  await userEvent.click(screen.getByRole('button', { name: 'Try again' }));
  expect(screen.getByRole('alert')).not.toHaveTextContent("That didn't work.");
  await act(async () => finish());
  expect(screen.getByRole('alert')).toHaveTextContent("That didn't work.");
});

test('a retry that works moves the lost focus to the main region', async () => {
  function Page() {
    const [failed, setFailed] = useState(true);
    return <main id="main" tabIndex={-1}>{failed ? <LoadFailed what="products" onRetry={async () => setFailed(false)} /> : 'Loaded'}</main>;
  }
  render(<Page />);
  await userEvent.click(screen.getByRole('button', { name: 'Try again' }));
  expect(screen.getByText('Loaded')).toHaveFocus();
});

test('says why when the owner can act on it', () => {
  render(<LoadFailed what="products" message="Reload this page to continue." onRetry={jest.fn()} />);
  expect(screen.getByRole('alert')).toHaveTextContent("We couldn't load your products.Reload this page to continue.");
});

test('focus goes to the element the page names when it has no main region', async () => {
  function Page() {
    const [failed, setFailed] = useState(true);
    return <div><p id="banner" tabIndex={-1}>Banner</p>{failed && <LoadFailed what="products" focusId="banner" onRetry={async () => setFailed(false)} />}</div>;
  }
  render(<Page />);
  await userEvent.click(screen.getByRole('button', { name: 'Try again' }));
  expect(screen.getByText('Banner')).toHaveFocus();
});
