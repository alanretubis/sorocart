import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { SaveControls } from '@/components/builder/SaveControls';

const setup = (over: Partial<React.ComponentProps<typeof SaveControls>> = {}) => {
  const props = { autoSave: false, onAutoSaveChange: jest.fn(), hasUnsavedChanges: false, isSaving: false, onSave: jest.fn(), ...over };
  render(<SaveControls {...props} />);
  return props;
};

test('with auto-save off, Save is disabled until there are unsaved changes', async () => {
  const props = setup();
  expect(screen.getByRole('switch', { name: 'Auto-save' })).not.toBeChecked();
  expect(screen.getByRole('status')).toHaveTextContent('All changes saved');
  expect(screen.getByRole('button', { name: 'Save changes' })).toBeDisabled();
  expect(props.onSave).not.toHaveBeenCalled();
});

test('unsaved changes are announced and Save sends them', async () => {
  const props = setup({ hasUnsavedChanges: true });
  expect(screen.getByRole('status')).toHaveTextContent('Unsaved changes');
  await userEvent.click(screen.getByRole('button', { name: 'Save changes' }));
  expect(props.onSave).toHaveBeenCalledTimes(1);
});

test('Save is disabled and the status says Saving while a save is in flight', () => {
  setup({ hasUnsavedChanges: true, isSaving: true });
  expect(screen.getByRole('status')).toHaveTextContent('Saving...');
  expect(screen.getByRole('button', { name: 'Save changes' })).toBeDisabled();
});

test('with auto-save on there is no Save button, and the switch reports the change', async () => {
  const props = setup({ autoSave: true });
  expect(screen.queryByRole('button', { name: 'Save changes' })).not.toBeInTheDocument();
  await userEvent.click(screen.getByRole('switch', { name: 'Auto-save' }));
  expect(props.onAutoSaveChange).toHaveBeenCalledWith(false);
});
