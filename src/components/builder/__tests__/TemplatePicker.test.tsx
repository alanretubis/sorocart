import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { TemplatePicker } from '@/components/builder/TemplatePicker';
import { STORE_TEMPLATES } from '@/lib/templates';
import { StoreDraft } from '@/types/store';

// jsdom has no crypto.randomUUID; hand out distinct uuid-shaped ids.
let uuidCount = 0;
beforeAll(() => {
  Object.defineProperty(globalThis, 'crypto', {
    value: { randomUUID: () => `00000000-0000-4000-8000-${String(++uuidCount).padStart(12, '0')}` },
    configurable: true,
  });
});

// The draft a template builds, with ids replaced, to compare structure.
const shape = (d: StoreDraft) => JSON.parse(JSON.stringify(d).replace(/"[0-9a-f-]{36}"/g, '"ID"'));

const build = (id: string) => {
  const t = STORE_TEMPLATES.find((x) => x.id === id);
  if (!t) throw new Error(`missing ${id}`);
  return t.build(() => crypto.randomUUID());
};

test('Marketplace is preselected and marked Recommended, Blank is offered', () => {
  render(<TemplatePicker onApply={jest.fn()} />);
  const marketplace = screen.getByRole('radio', { name: /Marketplace/ });
  const blank = screen.getByRole('radio', { name: /Blank/ });
  expect(marketplace).toBeChecked();
  expect(blank).not.toBeChecked();
  expect(screen.getByLabelText(/Marketplace/)).toBe(marketplace);
  expect(marketplace).toHaveAccessibleName(/Recommended/);
  expect(blank).not.toHaveAccessibleName(/Recommended/);
});

test('the Marketplace description lists its sections', () => {
  render(<TemplatePicker onApply={jest.fn()} />);
  const description = screen.getByRole('radio', { name: /Marketplace/ });
  for (const section of [/banner/i, /featured products/i, /three highlights/i, /Deals/, /Contact/, /header with product search/i]) {
    expect(description).toHaveAccessibleDescription(section);
  }
  expect(description).not.toHaveAccessibleDescription(/today's picks/i);
});

test('Apply builds the Marketplace once', async () => {
  const onApply = jest.fn();
  render(<TemplatePicker onApply={onApply} />);
  await userEvent.click(screen.getByRole('button', { name: 'Apply' }));
  expect(onApply).toHaveBeenCalledTimes(1);
  expect(shape(onApply.mock.calls[0][0])).toEqual(shape(build('marketplace')));
});

test('choosing Blank with the keyboard and applying builds the blank store', async () => {
  const onApply = jest.fn();
  render(<TemplatePicker onApply={onApply} />);
  screen.getByRole('radio', { name: /Marketplace/ }).focus();
  await userEvent.keyboard('{ArrowDown}');
  expect(screen.getByRole('radio', { name: /Blank/ })).toBeChecked();
  await userEvent.click(screen.getByRole('button', { name: 'Apply' }));
  expect(onApply).toHaveBeenCalledTimes(1);
  expect(onApply).toHaveBeenCalledWith(build('blank'));
});

test('a disabled picker does not apply', async () => {
  const onApply = jest.fn();
  render(<TemplatePicker onApply={onApply} disabled />);
  const apply = screen.getByRole('button', { name: 'Apply' });
  expect(apply).toBeDisabled();
  await userEvent.click(apply);
  expect(onApply).not.toHaveBeenCalled();
});
