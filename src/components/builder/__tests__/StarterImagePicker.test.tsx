import { fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { StarterImagePicker } from '../StarterImagePicker';
import { SettingsPanel } from '../SettingsPanel';

const path = '/media/clothing/product-1.svg';
const label = 'Clothing — product 1 — shirt';
const open = () => userEvent.click(screen.getByRole('button', { name: 'Choose starter image' }));

test('stages selection, applies a canonical path, closes and restores focus', async () => {
  const onSelect = jest.fn();
  render(<StarterImagePicker currentAddress="" onSelect={onSelect} />);
  expect(screen.queryByRole('radio')).not.toBeInTheDocument();
  await open();
  expect(screen.getByRole('button', { name: 'Use image' })).toBeDisabled();
  await userEvent.click(screen.getByRole('radio', { name: label }));
  expect(onSelect).not.toHaveBeenCalled();
  await userEvent.click(screen.getByRole('button', { name: 'Use image' }));
  expect(onSelect).toHaveBeenCalledWith(path);
  expect(screen.queryByRole('radio')).not.toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Choose starter image' })).toHaveFocus();
});

test.each(['Cancel', 'Escape', 'toggle'])('%s discards pending choices, reopening uses the latest address', async (action) => {
  const onSelect = jest.fn();
  const outerEscape = jest.fn();
  const { rerender } = render(<div onKeyDown={outerEscape}><StarterImagePicker currentAddress={path} onSelect={onSelect} /></div>);
  await open();
  expect(screen.getByRole('radio', { name: label })).toBeChecked();
  await userEvent.click(screen.getByRole('radio', { name: 'Retail — hero — bag' }));
  if (action === 'Escape') await userEvent.keyboard('{Escape}');
  else if (action === 'toggle') await open();
  else await userEvent.click(screen.getByRole('button', { name: 'Cancel' }));
  expect(onSelect).not.toHaveBeenCalled();
  expect(outerEscape).not.toHaveBeenCalled();
  expect(screen.getByRole('button', { name: 'Choose starter image' })).toHaveFocus();
  await open();
  expect(screen.getByRole('radio', { name: label })).toBeChecked();
  await userEvent.click(screen.getByRole('button', { name: 'Cancel' }));
  rerender(<div onKeyDown={outerEscape}><StarterImagePicker currentAddress="/media/sports/hero.svg" onSelect={onSelect} /></div>);
  await open();
  expect(screen.getByRole('radio', { name: 'Sports — hero — ball' })).toBeChecked();
});

test('filter retains visible choices and discards hidden choices permanently', async () => {
  render(<StarterImagePicker currentAddress={path} onSelect={jest.fn()} />);
  await open();
  await userEvent.click(screen.getByRole('button', { name: 'Clothing' }));
  expect(screen.getAllByRole('radio')).toHaveLength(13);
  expect(screen.getByRole('radio', { name: label })).toBeChecked();
  await userEvent.click(screen.getByRole('button', { name: 'Sports' }));
  expect(screen.getByRole('button', { name: 'Use image' })).toBeDisabled();
  await userEvent.click(screen.getByRole('button', { name: 'All' }));
  expect(screen.getByRole('radio', { name: label })).not.toBeChecked();
  expect(screen.getByRole('button', { name: 'Use image' })).toBeDisabled();
});

test.each(['', 'https://example.com/photo.png'])('external or empty address %s has no selected image or external preview', async (currentAddress) => {
  const { container } = render(<StarterImagePicker currentAddress={currentAddress} onSelect={jest.fn()} />);
  await open();
  expect(container.querySelector('input:checked')).toBeNull();
  expect(container.querySelector('img[src^="https:"]')).toBeNull();
  expect(screen.getByRole('button', { name: 'Use image' })).toBeDisabled();
});

test('failed selected thumbnail becomes unavailable and another usable selection recovers', async () => {
  const onSelect = jest.fn();
  const { container } = render(<StarterImagePicker currentAddress={path} onSelect={onSelect} />);
  await open();
  fireEvent.error(container.querySelector(`img[src="${path}"]`)!);
  expect(screen.getByText('Image unavailable')).toBeInTheDocument();
  expect(screen.getByRole('radio', { name: label })).toBeDisabled();
  expect(screen.getByRole('button', { name: 'Use image' })).toBeDisabled();
  await userEvent.click(screen.getByRole('radio', { name: 'Sports — hero — ball' }));
  await userEvent.click(screen.getByRole('button', { name: 'Use image' }));
  expect(onSelect).toHaveBeenCalledWith('/media/sports/hero.svg');
});

test('mounted instances have independent radio groups and unique ids', async () => {
  const { container } = render(<><StarterImagePicker currentAddress={path} onSelect={jest.fn()} /><StarterImagePicker currentAddress={path} onSelect={jest.fn()} /></>);
  for (const button of screen.getAllByRole('button', { name: 'Choose starter image' })) await userEvent.click(button);
  const panels = screen.getAllByRole('region', { name: 'Starter images' });
  const radios = panels.map((panel) => within(panel).getByRole('radio', { name: label }));
  expect(radios[0].getAttribute('name')).not.toBe(radios[1].getAttribute('name'));
  for (const radio of radios) expect(radio).toBeChecked();
  const ids = Array.from(container.querySelectorAll('[id]'), (node) => node.id);
  expect(new Set(ids).size).toBe(ids.length);
});

test('block identity remount discards pending selection', async () => {
  const { rerender } = render(<StarterImagePicker key="one" currentAddress={path} onSelect={jest.fn()} />);
  await open();
  await userEvent.click(screen.getByRole('radio', { name: 'Sports — hero — ball' }));
  rerender(<StarterImagePicker key="two" currentAddress="" onSelect={jest.fn()} />);
  expect(screen.queryByRole('radio')).not.toBeInTheDocument();
  await open();
  expect(screen.getByRole('button', { name: 'Use image' })).toBeDisabled();
});

test('Escape is handled before the enclosing settings panel capture handler', async () => {
  function Harness() {
    const [settingsOpen, setSettingsOpen] = useState(true);
    return settingsOpen ? (
      <SettingsPanel name="image block" onClose={() => setSettingsOpen(false)}>
        <StarterImagePicker currentAddress="" onSelect={jest.fn()} />
      </SettingsPanel>
    ) : null;
  }
  render(<Harness />);
  await open();
  await userEvent.click(screen.getByRole('radio', { name: label }));
  await userEvent.keyboard('{Escape}');
  expect(screen.getByRole('heading', { name: 'Image block settings' })).toBeInTheDocument();
  expect(screen.queryByRole('radio', { name: label })).not.toBeInTheDocument();
});
import { useState } from 'react';
