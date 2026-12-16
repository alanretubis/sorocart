import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { StoreSwitcher, STORE_LIMIT_MESSAGE } from '@/components/builder/StoreSwitcher';

const A = { id: 's-a', handle: 'my-store', name: '' };
const B = { id: 's-b', handle: 'second-shop', name: 'Second shop' };
const json = (status: number, body: unknown) => Promise.resolve({ ok: status < 400, status, json: () => Promise.resolve(body) } as Response);
let fetchMock: jest.Mock;
beforeEach(() => { fetchMock = jest.fn(() => json(200, { available: true, handle: 'x' })); global.fetch = fetchMock; });

const setup = (over: Partial<React.ComponentProps<typeof StoreSwitcher>> = {}) => {
  const onSelect = jest.fn();
  const onCreated = jest.fn();
  const view = render(<StoreSwitcher accountId="acct-1" stores={[A, B]} storeId="s-a" limit={3} onSelect={onSelect} onCreated={onCreated} {...over} />);
  const desktop = view.container.querySelector('[data-store-switcher]') as HTMLDetailsElement;
  return { onSelect, onCreated, desktop, ...view };
};

test('shows nothing while the owner has no store (the first save makes it)', () => {
  const { container } = render(<StoreSwitcher accountId="acct-1" stores={[]} storeId={null} limit={1} onSelect={jest.fn()} onCreated={jest.fn()} />);
  expect(container).toBeEmptyDOMElement();
});

test('lists every store by name (or handle when unnamed), marks the selected one, and switches on click', async () => {
  const { desktop, onSelect } = setup();
  expect(desktop.querySelector('summary')).toHaveTextContent('Store: my-store');
  const list = within(desktop).getByRole('list', { name: 'Your stores' });
  const buttons = within(list).getAllByRole('button');
  expect(buttons.map((b) => b.textContent)).toEqual(['my-store', 'Second shopsecond-shop']);
  expect(buttons[0]).toHaveAttribute('aria-current', 'true');
  expect(buttons[1]).not.toHaveAttribute('aria-current');
  desktop.open = true;
  await userEvent.click(buttons[1]);
  expect(onSelect).toHaveBeenCalledWith('s-b');
  expect(desktop.open).toBe(false);
  await userEvent.click(buttons[0]);
  expect(onSelect).toHaveBeenCalledTimes(1);
});

test('at the limit Create store is disabled and says why, in both layouts', async () => {
  const { desktop } = setup({ limit: 2 });
  const create = within(desktop).getByRole('button', { name: 'Create store' });
  expect(create).toBeDisabled();
  expect(create).toHaveAccessibleDescription(STORE_LIMIT_MESSAGE);
  await userEvent.click(screen.getByRole('combobox', { name: 'Store' }));
  expect(await screen.findByRole('option', { name: 'Create store' })).toHaveAttribute('aria-disabled', 'true');
  expect(screen.getAllByText(STORE_LIMIT_MESSAGE)).toHaveLength(2);
});

test('the phone Select switches stores and its last entry opens Create store', async () => {
  const { onSelect } = setup();
  await userEvent.click(screen.getByRole('combobox', { name: 'Store' }));
  await userEvent.click(await screen.findByRole('option', { name: 'Second shop' }));
  expect(onSelect).toHaveBeenCalledWith('s-b');
  await userEvent.click(screen.getByRole('combobox', { name: 'Store' }));
  await userEvent.click(await screen.findByRole('option', { name: 'Create store' }));
  expect(await screen.findByRole('dialog', { name: 'Create store' })).toBeInTheDocument();
  expect(onSelect).toHaveBeenCalledTimes(1);
});

test('Create store suggests an address from the name, checks it, creates the store and hands it over', async () => {
  const { desktop, onCreated } = setup();
  await userEvent.click(within(desktop).getByRole('button', { name: 'Create store' }));
  const dialog = await screen.findByRole('dialog', { name: 'Create store' });
  await userEvent.type(within(dialog).getByLabelText('Store name'), 'Café Uno');
  expect(within(dialog).getByLabelText('Store address')).toHaveValue('cafe-uno');
  fetchMock.mockImplementation((url: string) => (url.startsWith('/api/stores/handle')
    ? json(200, { available: true, handle: 'cafe-uno' })
    : json(201, { id: 's-new', handle: 'cafe-uno', name: 'Café Uno' })));
  expect(await within(dialog).findByText('/s/cafe-uno is available.')).toBeInTheDocument();
  expect(fetchMock).toHaveBeenCalledWith('/api/stores/handle?handle=cafe-uno', expect.objectContaining({ cache: 'no-store' }));
  await userEvent.click(within(dialog).getByRole('button', { name: 'Create store' }));
  await waitFor(() => expect(onCreated).toHaveBeenCalledWith({ id: 's-new', handle: 'cafe-uno', name: 'Café Uno' }));
  expect(fetchMock).toHaveBeenCalledWith('/api/stores', expect.objectContaining({ method: 'POST', body: JSON.stringify({ name: 'Café Uno', handle: 'cafe-uno' }) }));
  await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
});

test('a taken address blocks Create; a blank one is left out so the server suggests one; server errors are shown', async () => {
  const { desktop, onCreated } = setup();
  await userEvent.click(within(desktop).getByRole('button', { name: 'Create store' }));
  const dialog = await screen.findByRole('dialog', { name: 'Create store' });
  fetchMock.mockImplementation(() => json(200, { available: false, error: 'That handle is taken.' }));
  await userEvent.type(within(dialog).getByLabelText('Store name'), 'Shop');
  expect(await within(dialog).findByText('That handle is taken.')).toBeInTheDocument();
  expect(within(dialog).getByRole('button', { name: 'Create store' })).toBeDisabled();
  await userEvent.clear(within(dialog).getByLabelText('Store address'));
  fetchMock.mockImplementation(() => json(409, { error: STORE_LIMIT_MESSAGE }));
  await userEvent.click(within(dialog).getByRole('button', { name: 'Create store' }));
  expect(await within(dialog).findByRole('alert')).toHaveTextContent(STORE_LIMIT_MESSAGE);
  expect(fetchMock).toHaveBeenLastCalledWith('/api/stores', expect.objectContaining({ body: JSON.stringify({ name: 'Shop' }) }));
  expect(onCreated).not.toHaveBeenCalled();
});

test('a blank name is refused without a request', async () => {
  const { desktop } = setup();
  await userEvent.click(within(desktop).getByRole('button', { name: 'Create store' }));
  const dialog = await screen.findByRole('dialog', { name: 'Create store' });
  await userEvent.click(within(dialog).getByRole('button', { name: 'Create store' }));
  expect(within(dialog).getByRole('alert')).toHaveTextContent('Enter a store name.');
  expect(fetchMock).not.toHaveBeenCalled();
});

test("at a plan's store limit it shows the plan's upgrade prompt", () => {
  const message = 'Your Free plan includes 1 store. Upgrade your plan to add more.';
  const { desktop } = setup({ limit: 2, limitMessage: message });
  expect(within(desktop).getByRole('button', { name: 'Create store' })).toHaveAccessibleDescription(message);
});
