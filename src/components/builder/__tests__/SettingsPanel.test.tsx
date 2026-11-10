import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { SettingsPanel } from '@/components/builder/SettingsPanel';

test('shows the block name with a Close button above its children', async () => {
  const onClose = jest.fn();
  render(
    <SettingsPanel name="hero block" onClose={onClose}>
      <p>fields</p>
    </SettingsPanel>,
  );
  const header = screen.getByRole('heading', { name: 'Hero block settings' });
  expect(header).toHaveAttribute('tabindex', '-1');
  expect(screen.getByText('fields')).toBeInTheDocument();
  await userEvent.click(screen.getByRole('button', { name: 'Close' }));
  expect(onClose).toHaveBeenCalledTimes(1);
});

test('Escape inside the panel closes it, even when a child stops key events', async () => {
  const onClose = jest.fn();
  render(
    <SettingsPanel name="hero block" onClose={onClose}>
      <div onKeyDown={(e) => e.stopPropagation()}>
        <input aria-label="Title" />
      </div>
    </SettingsPanel>,
  );
  await userEvent.type(screen.getByLabelText('Title'), '{Escape}');
  expect(onClose).toHaveBeenCalledTimes(1);
});
