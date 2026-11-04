import { render, screen, fireEvent } from '@testing-library/react';
import { ThemeEditor } from '@/components/builder/ThemeEditor';
import { THEME_PRESETS } from '@/lib/themePresets';
import { StoreTheme } from '@/types/store';

const theme: StoreTheme = THEME_PRESETS[0].theme;

test('changing a color calls setTheme and saveTheme with the new theme', () => {
  const setTheme = jest.fn();
  const saveTheme = jest.fn();
  const { container } = render(<ThemeEditor theme={theme} setTheme={setTheme} saveTheme={saveTheme} />);
  const input = container.querySelector('input[type="color"]') as HTMLInputElement;
  fireEvent.change(input, { target: { value: '#ff0000' } });
  expect(setTheme).toHaveBeenCalledWith({ ...theme, primaryColor: '#ff0000' });
  expect(saveTheme).toHaveBeenCalledWith({ ...theme, primaryColor: '#ff0000' });
});

test('renders a button per preset', () => {
  render(<ThemeEditor theme={theme} setTheme={jest.fn()} saveTheme={jest.fn()} />);
  for (const preset of THEME_PRESETS) {
    expect(screen.getByRole('button', { name: preset.name })).toBeInTheDocument();
  }
});
