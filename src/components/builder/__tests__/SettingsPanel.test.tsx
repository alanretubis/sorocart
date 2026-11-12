import { fireEvent, render, screen } from '@testing-library/react';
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

test('the header is a level 3 heading with the readable text colours', () => {
  render(<SettingsPanel name="hero block" onClose={jest.fn()}><p>x</p></SettingsPanel>);
  const header = screen.getByRole('heading', { name: 'Hero block settings', level: 3 });
  expect(header).toHaveClass('text-slate-800', 'dark:text-slate-800');
});

test('Escape while an input method is composing does not close the panel', () => {
  const onClose = jest.fn();
  render(<SettingsPanel name="hero block" onClose={onClose}><input aria-label="Title" /></SettingsPanel>);
  fireEvent.keyDown(screen.getByLabelText('Title'), { key: 'Escape', isComposing: true });
  expect(onClose).not.toHaveBeenCalled();
  fireEvent.keyDown(screen.getByLabelText('Title'), { key: 'Escape' });
  expect(onClose).toHaveBeenCalledTimes(1);
});
