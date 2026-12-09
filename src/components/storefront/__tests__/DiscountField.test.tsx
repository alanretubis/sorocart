import React from 'react';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { DiscountField, type Applied } from '@/components/storefront/DiscountField';

const json = (status: number, body: unknown) => Promise.resolve({ ok: status < 400, status, json: () => Promise.resolve(body) } as Response);
const applied: Applied = { code: 'SUMMER10', subtotal: '36.50', discount: '3.65', total: '32.85', assetCode: 'XLM' };
let fetchMock: jest.Mock;
beforeEach(() => { fetchMock = jest.fn(); global.fetch = fetchMock; });

test('an empty field says to enter a code and sends nothing', async () => {
  const onChange = jest.fn();
  render(<DiscountField publicKey="GABC" applied={null} onChange={onChange} />);
  await userEvent.click(screen.getByRole('button', { name: 'Apply' }));
  expect(screen.getByRole('alert')).toHaveTextContent('Enter a discount code.');
  expect(screen.getByLabelText('Discount code')).toHaveAttribute('aria-describedby', screen.getByRole('alert').id);
  expect(fetchMock).not.toHaveBeenCalled();
  expect(onChange).not.toHaveBeenCalled();
});

test('Apply posts the store and code and reports the applied discount', async () => {
  const onChange = jest.fn();
  fetchMock.mockImplementationOnce(() => json(200, { code: 'SUMMER10', subtotal: '36.50', discount: '3.65', total: '32.85', assetCode: 'XLM' }));
  render(<DiscountField publicKey="GABC" applied={null} onChange={onChange} />);
  await userEvent.type(screen.getByLabelText('Discount code'), 'summer10');
  await userEvent.click(screen.getByRole('button', { name: 'Apply' }));
  await waitFor(() => expect(onChange).toHaveBeenCalledWith(applied));
  expect(fetchMock).toHaveBeenCalledWith('/api/shopper/discount', expect.objectContaining({ method: 'POST' }));
  expect(JSON.parse(fetchMock.mock.calls[0][1].body)).toEqual({ store: 'GABC', code: 'summer10' });
});

test('pressing Enter in the field applies the code and does not submit an enclosing form', async () => {
  const onSubmit = jest.fn((e: React.FormEvent) => e.preventDefault());
  fetchMock.mockImplementationOnce(() => json(200, { ...applied }));
  const onChange = jest.fn();
  render(<form onSubmit={onSubmit}><DiscountField publicKey="GABC" applied={null} onChange={onChange} /></form>);
  await userEvent.type(screen.getByLabelText('Discount code'), 'SUMMER10{Enter}');
  await waitFor(() => expect(onChange).toHaveBeenCalledWith(applied));
  expect(onSubmit).not.toHaveBeenCalled();
});

test('a refused code shows its message linked to the field and keeps the typed text', async () => {
  fetchMock.mockImplementationOnce(() => json(400, { error: 'That code has expired.' }));
  render(<DiscountField publicKey="GABC" applied={null} onChange={jest.fn()} />);
  await userEvent.type(screen.getByLabelText('Discount code'), 'OLD');
  await userEvent.click(screen.getByRole('button', { name: 'Apply' }));
  const alert = await screen.findByRole('alert');
  expect(alert).toHaveTextContent('That code has expired.');
  expect(screen.getByLabelText('Discount code')).toHaveAttribute('aria-describedby', alert.id);
  expect(screen.getByLabelText('Discount code')).toHaveValue('OLD');
});

test('while applying the button is busy and disabled', async () => {
  let release: (v: Response) => void = () => undefined;
  fetchMock.mockImplementationOnce(() => new Promise<Response>((r) => { release = r; }));
  render(<DiscountField publicKey="GABC" applied={null} onChange={jest.fn()} />);
  await userEvent.type(screen.getByLabelText('Discount code'), 'X');
  await userEvent.click(screen.getByRole('button', { name: 'Apply' }));
  const button = screen.getByRole('button', { name: 'Apply' });
  expect(button).toBeDisabled();
  expect(button).toHaveAttribute('aria-busy', 'true');
  release({ ok: false, status: 400, json: () => Promise.resolve({ error: 'Nope.' }) } as Response);
  expect(await screen.findByRole('alert')).toHaveTextContent('Nope.');
  expect(screen.getByRole('button', { name: 'Apply' })).toBeEnabled();
});

test('an applied code shows its discount and Remove clears it', async () => {
  const onChange = jest.fn();
  render(<DiscountField publicKey="GABC" applied={applied} onChange={onChange} />);
  expect(screen.getByText('Discount (SUMMER10)')).toBeInTheDocument();
  expect(screen.getByText('−3.65 XLM')).toBeInTheDocument();
  await userEvent.click(screen.getByRole('button', { name: 'Remove' }));
  expect(onChange).toHaveBeenCalledWith(null);
});

test('focus follows the control that takes over: Remove after applying, the code field after removing', async () => {
  fetchMock.mockImplementationOnce(() => json(200, { ...applied }));
  const Harness = () => {
    const [a, setA] = React.useState<Applied | null>(null);
    return <DiscountField publicKey="GABC" applied={a} onChange={setA} />;
  };
  render(<Harness />);
  await userEvent.type(screen.getByLabelText('Discount code'), 'SUMMER10');
  await userEvent.click(screen.getByRole('button', { name: 'Apply' }));
  await waitFor(() => expect(screen.getByRole('button', { name: 'Remove' })).toHaveFocus());
  await userEvent.click(screen.getByRole('button', { name: 'Remove' }));
  expect(screen.getByLabelText('Discount code')).toHaveFocus();
});

test('a successful apply is announced once in a status region, and Remove clears it', async () => {
  fetchMock.mockImplementationOnce(() => json(200, { ...applied }));
  const Harness = () => {
    const [a, setA] = React.useState<Applied | null>(null);
    return <DiscountField publicKey="GABC" applied={a} onChange={setA} />;
  };
  render(<Harness />);
  const region = screen.getByRole('status');
  expect(region).toBeEmptyDOMElement();
  await userEvent.type(screen.getByLabelText('Discount code'), 'SUMMER10');
  await userEvent.click(screen.getByRole('button', { name: 'Apply' }));
  await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent('Discount (SUMMER10) applied. Total: 32.85 XLM'));
  expect(screen.getByRole('status')).toBe(region);
  expect(screen.getAllByRole('status')).toHaveLength(1);
  await userEvent.click(screen.getByRole('button', { name: 'Remove' }));
  expect(screen.getByRole('status')).toBe(region);
  expect(region).toBeEmptyDOMElement();
});
