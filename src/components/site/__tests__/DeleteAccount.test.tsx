import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { DeleteAccount } from '@/components/site/DeleteAccount';

const reply = (status: number, body: unknown) => ({ ok: status < 400, status, json: async () => body }) as unknown as Response;
const setup = async (request: jest.Mock) => {
  const onDeleted = jest.fn();
  render(<DeleteAccount request={request} onDeleted={onDeleted}><p>What goes</p></DeleteAccount>);
  await userEvent.click(screen.getByRole('button', { name: 'Delete account' }));
  return onDeleted;
};
const confirmButton = () => screen.getByRole('button', { name: 'Delete my account' });

test('nothing is sent until the word is typed exactly', async () => {
  const request = jest.fn(async () => reply(200, { success: true }));
  const onDeleted = await setup(request);
  expect(screen.getByText('What goes')).toBeInTheDocument();
  expect(confirmButton()).toBeDisabled();
  await userEvent.type(screen.getByLabelText('Type DELETE to confirm'), 'delete{Enter}');
  expect(confirmButton()).toBeDisabled();
  expect(request).not.toHaveBeenCalled();
  await userEvent.clear(screen.getByLabelText('Type DELETE to confirm'));
  await userEvent.type(screen.getByLabelText('Type DELETE to confirm'), 'DELETE');
  await userEvent.click(confirmButton());
  expect(request).toHaveBeenCalledWith({ confirm: 'DELETE' });
  expect(onDeleted).toHaveBeenCalledTimes(1);
});

test('a refusal shows the reason, a server error a plain message, and neither counts as deleted', async () => {
  const request = jest.fn().mockResolvedValueOnce(reply(409, { error: 'Your stores have 1 pending order.' })).mockResolvedValueOnce(reply(500, { error: 'Internal Server Error' }));
  const onDeleted = await setup(request);
  await userEvent.type(screen.getByLabelText('Type DELETE to confirm'), 'DELETE');
  await userEvent.click(confirmButton());
  expect(await screen.findByRole('alert')).toHaveTextContent('Your stores have 1 pending order.');
  await userEvent.click(confirmButton());
  expect(await screen.findByText("Couldn't delete your account. Please try again.")).toBeInTheDocument();
  expect(onDeleted).not.toHaveBeenCalled();
});

test('money left in a SoroCart wallet stops the deletion until the owner gives it up', async () => {
  const request = jest.fn().mockResolvedValueOnce(reply(409, { error: 'Your SoroCart wallet still holds money.', code: 'wallet_not_empty' })).mockResolvedValueOnce(reply(200, { success: true }));
  const onDeleted = await setup(request);
  expect(screen.queryByRole('checkbox')).not.toBeInTheDocument();
  await userEvent.type(screen.getByLabelText('Type DELETE to confirm'), 'DELETE');
  await userEvent.click(confirmButton());
  expect(await screen.findByRole('alert')).toHaveTextContent('still holds money');
  expect(onDeleted).not.toHaveBeenCalled();
  await userEvent.click(screen.getByRole('checkbox', { name: /I give up the money/ }));
  await userEvent.click(confirmButton());
  expect(request).toHaveBeenLastCalledWith({ confirm: 'DELETE', leaveMoney: true });
  expect(onDeleted).toHaveBeenCalledTimes(1);
});
