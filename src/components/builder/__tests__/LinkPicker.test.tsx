import { render, screen, fireEvent } from '@testing-library/react';
import { LinkPicker } from '@/components/builder/LinkPicker';
import { chooseOption } from './selectHelpers';

test.each(['http:x', 'https:evil.com', 'https:///x', 'mailto:'])('shows the full-address message for %s', (text) => {
  render(<LinkPicker value={{ kind: 'url', href: 'https://ok.example' }} pages={[]} onChange={jest.fn()} />);
  fireEvent.change(screen.getByLabelText('Address'), { target: { value: text } });
  expect(screen.getByRole('alert')).toHaveTextContent('Enter a full address');
});

test('accepts a valid address without the message', () => {
  const onChange = jest.fn();
  render(<LinkPicker value={{ kind: 'url', href: 'https://ok.example' }} pages={[]} onChange={onChange} />);
  fireEvent.change(screen.getByLabelText('Address'), { target: { value: 'mailto:a@b.co' } });
  expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  expect(onChange).toHaveBeenLastCalledWith({ kind: 'url', href: 'mailto:a@b.co' });
});

test('with no fallback and an empty or unsafe address, the note says nothing is linked yet', async () => {
  render(<LinkPicker value={null} pages={[]} onChange={jest.fn()} />);
  await chooseOption('Link', 'Outside address');
  expect(screen.getByText('Enter an address; until then there is no link.')).toBeInTheDocument();
  fireEvent.change(screen.getByLabelText('Address'), { target: { value: 'https://ok.example' } });
  expect(screen.queryByText(/until then/)).not.toBeInTheDocument();
});
