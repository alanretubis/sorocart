import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

// Radix Select is not a native select: open it from its labelled trigger and
// click the option by name.
export const chooseOption = async (label: string, option: string) => {
  await userEvent.click(screen.getByRole('combobox', { name: label }));
  await userEvent.click(await screen.findByRole('option', { name: option }));
};
