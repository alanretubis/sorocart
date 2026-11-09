import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { SidebarToggle } from '@/components/builder/SidebarToggle';

test('open: the button offers to hide the sidebar and reports it expanded', () => {
  render(<SidebarToggle collapsed={false} onToggle={jest.fn()} controls="builder-sidebar" />);
  const button = screen.getByRole('button', { name: 'Hide sidebar' });
  expect(button).toHaveAttribute('aria-expanded', 'true');
  expect(button).toHaveAttribute('aria-controls', 'builder-sidebar');
});

test('collapsed: the button offers to show the sidebar and reports it collapsed', () => {
  render(<SidebarToggle collapsed onToggle={jest.fn()} controls="builder-sidebar" />);
  const button = screen.getByRole('button', { name: 'Show sidebar' });
  expect(button).toHaveAttribute('aria-expanded', 'false');
});

test('clicking it, or pressing Enter, calls onToggle', async () => {
  const onToggle = jest.fn();
  render(<SidebarToggle collapsed={false} onToggle={onToggle} controls="builder-sidebar" />);
  await userEvent.click(screen.getByRole('button', { name: 'Hide sidebar' }));
  screen.getByRole('button', { name: 'Hide sidebar' }).focus();
  await userEvent.keyboard('{Enter}');
  expect(onToggle).toHaveBeenCalledTimes(2);
});
