import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { PaneToggle } from '@/components/builder/PaneToggle';

test('open: the button offers to hide the named pane and reports it expanded', () => {
  render(<PaneToggle collapsed={false} onToggle={jest.fn()} controls="builder-settings" label="settings panel" />);
  const button = screen.getByRole('button', { name: 'Hide settings panel' });
  expect(button).toHaveAttribute('aria-expanded', 'true');
  expect(button).toHaveAttribute('aria-controls', 'builder-settings');
});

test('collapsed: the button offers to show the named pane and reports it collapsed', () => {
  render(<PaneToggle collapsed onToggle={jest.fn()} controls="builder-settings" label="settings panel" side="right" />);
  const button = screen.getByRole('button', { name: 'Show settings panel' });
  expect(button).toHaveAttribute('aria-expanded', 'false');
  expect(button).toHaveAttribute('aria-controls', 'builder-settings');
});

test('clicking it, or pressing Enter, calls onToggle', async () => {
  const onToggle = jest.fn();
  render(<PaneToggle collapsed={false} onToggle={onToggle} controls="builder-settings" label="settings panel" />);
  await userEvent.click(screen.getByRole('button', { name: 'Hide settings panel' }));
  screen.getByRole('button', { name: 'Hide settings panel' }).focus();
  await userEvent.keyboard('{Enter}');
  expect(onToggle).toHaveBeenCalledTimes(2);
});
