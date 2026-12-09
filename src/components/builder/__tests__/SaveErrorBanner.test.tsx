import { render, screen, fireEvent } from '@testing-library/react';
import { SaveErrorBanner } from '@/components/builder/SaveErrorBanner';

test('renders nothing without an error', () => {
  const { container } = render(<SaveErrorBanner message={null} onRetry={jest.fn()} />);
  expect(container).toBeEmptyDOMElement();
});

test('shows the message as an alert and Try again calls onRetry', () => {
  const onRetry = jest.fn();
  render(<SaveErrorBanner message="Too many blocks" onRetry={onRetry} />);
  expect(screen.getByRole('alert')).toHaveTextContent('Too many blocks');
  fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
  expect(onRetry).toHaveBeenCalledTimes(1);
});
