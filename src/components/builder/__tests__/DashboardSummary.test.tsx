import { render, screen } from '@testing-library/react';
import { DashboardSummary } from '@/components/builder/DashboardSummary';

const tile = (label: string) => screen.getByText(label).parentElement as HTMLElement;

test('DashboardSummary shows the Newsletter subscribers tile with the count and "..." while loading', () => {
  const { rerender } = render(
    <DashboardSummary productCount={2} contactSubmissionCount={5} newsletterSubscriberCount={7} isLoading={false} />,
  );
  expect(tile('Newsletter subscribers')).toHaveTextContent(/^Newsletter subscribers7$/);
  expect(tile('Products')).toHaveTextContent(/^Products2$/);
  expect(tile('Contact Submissions')).toHaveTextContent(/^Contact Submissions5$/);

  rerender(<DashboardSummary productCount={2} contactSubmissionCount={5} newsletterSubscriberCount={7} isLoading />);
  expect(tile('Newsletter subscribers')).toHaveTextContent(/^Newsletter subscribers\.\.\.$/);

  rerender(<DashboardSummary productCount={0} contactSubmissionCount={0} newsletterSubscriberCount={0} isLoading={false} />);
  expect(tile('Newsletter subscribers')).toHaveTextContent(/^Newsletter subscribers0$/);
});
