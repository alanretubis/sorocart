import { render, screen, fireEvent } from '@testing-library/react';
import { ThemeEditor } from '@/components/builder/ThemeEditor';
import { THEME_PRESETS } from '@/lib/themePresets';
import { chooseOption } from './selectHelpers';
import { StoreTheme } from '@/types/store';

const theme: StoreTheme = THEME_PRESETS[0].theme;

test('changing a color calls onChange with the full new theme', () => {
  const onChange = jest.fn();
  const { container } = render(<ThemeEditor theme={theme} onChange={onChange} />);
  const input = container.querySelector('input[type="color"]') as HTMLInputElement;
  fireEvent.change(input, { target: { value: '#ff0000' } });
  expect(onChange).toHaveBeenCalledTimes(1);
  expect(onChange).toHaveBeenCalledWith({ ...theme, primaryColor: '#ff0000' });
});

test('choosing a font calls onChange with the full new theme', async () => {
  const onChange = jest.fn();
  render(<ThemeEditor theme={theme} onChange={onChange} />);
  await chooseOption('Typography', 'Roboto');
  expect(onChange).toHaveBeenCalledWith({ ...theme, fontFamily: 'Roboto' });
});

test('clicking a preset calls onChange with that preset theme', () => {
  const onChange = jest.fn();
  render(<ThemeEditor theme={theme} onChange={onChange} />);
  const preset = THEME_PRESETS[THEME_PRESETS.length - 1];
  fireEvent.click(screen.getByRole('button', { name: preset.name }));
  expect(onChange).toHaveBeenCalledWith(preset.theme);
});

test('Save Theme calls onChange with the current theme', () => {
  const onChange = jest.fn();
  render(<ThemeEditor theme={theme} onChange={onChange} />);
  fireEvent.click(screen.getByRole('button', { name: 'Save Theme' }));
  expect(onChange).toHaveBeenCalledWith(theme);
});

test('renders a button per preset', () => {
  render(<ThemeEditor theme={theme} onChange={jest.fn()} />);
  for (const preset of THEME_PRESETS) {
    expect(screen.getByRole('button', { name: preset.name })).toBeInTheDocument();
  }
});
