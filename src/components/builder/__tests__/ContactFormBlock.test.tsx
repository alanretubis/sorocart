import React from 'react';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { ContactFormBlock } from '../ContactFormBlock';

afterEach(() => {
  jest.restoreAllMocks();
});

const fill = async () => {
  await userEvent.type(screen.getByLabelText('Name'), 'Ada');
  await userEvent.type(screen.getByLabelText('Email'), 'ada@example.com');
  await userEvent.type(screen.getByLabelText('Message'), 'Hello');
};

test('each field is reachable by its label', () => {
  render(<ContactFormBlock publicKey="G1" heading="" intro="" />);
  expect(screen.getByLabelText('Name')).toBeInTheDocument();
  expect(screen.getByLabelText('Email')).toBeInTheDocument();
  expect(screen.getByLabelText('Message').tagName).toBe('TEXTAREA');
});

test('fields and the submit button show a keyboard focus style', () => {
  render(<ContactFormBlock publicKey="G1" heading="" intro="" />);
  for (const el of [screen.getByLabelText('Name'), screen.getByLabelText('Email'), screen.getByLabelText('Message'), screen.getByRole('button', { name: 'Send Message' })]) {
    expect(el.className).toContain('focus-visible:');
  }
});

test('the submit button is disabled while sending and then shows the success text', async () => {
  let resolve: (r: Response) => void = () => {};
  global.fetch = jest.fn(() => new Promise<Response>((r) => { resolve = r; })) as jest.Mock;
  render(<ContactFormBlock publicKey="G1" heading="" intro="" />);
  await fill();
  await userEvent.click(screen.getByRole('button', { name: 'Send Message' }));
  const sending = await screen.findByRole('button', { name: 'Sending...' });
  expect(sending).toBeDisabled();
  resolve({ ok: true, json: async () => ({}) } as Response);
  expect(await screen.findByText('Message sent. Thank you!')).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Send Message' })).toBeEnabled();
});

test('a failed send shows the error text', async () => {
  global.fetch = jest.fn(async () => ({ ok: false, json: async () => ({ error: 'Nope' }) }) as Response) as jest.Mock;
  render(<ContactFormBlock publicKey="G1" heading="" intro="" />);
  await fill();
  await userEvent.click(screen.getByRole('button', { name: 'Send Message' }));
  await waitFor(() => expect(screen.getByText('Nope')).toBeInTheDocument());
});

test('the controls keep the legacy storefront look', () => {
  render(<ContactFormBlock publicKey="G1" heading="" intro="" />);
  expect(screen.getByLabelText('Name').className).toContain('bg-slate-50');
  expect(screen.getByRole('button', { name: 'Send Message' }).className).toContain('bg-blue-600');
});
