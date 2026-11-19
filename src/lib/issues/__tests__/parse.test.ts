/** @jest-environment node */
import { ApiError } from '@/lib/auth/http';
import { parseMessage, parseOutcome, parseReason } from '../parse';

function failure(fn: () => unknown): ApiError {
  try { fn(); } catch (e) { expect(e).toBeInstanceOf(ApiError); expect((e as ApiError).status).toBe(400); return e as ApiError; }
  throw new Error('did not throw');
}

describe('parseMessage', () => {
  it('trims', () => expect(parseMessage('  hi  ')).toBe('hi'));
  it.each(['', '   ', 5, null])('refuses %p', (v) => expect(failure(() => parseMessage(v)).message).toBe('Write a message.'));
  it('allows 1,000 characters, refuses 1,001', () => {
    expect(parseMessage('a'.repeat(1000))).toHaveLength(1000);
    expect(failure(() => parseMessage('a'.repeat(1001))).message).toBe('Keep your message under 1,000 characters.');
  });
  it('leaves markup as literal text', () => expect(parseMessage('<b>x</b>')).toBe('<b>x</b>'));
});

describe('parseReason', () => {
  it('accepts a reason', () => expect(parseReason('REFUND')).toBe('REFUND'));
  it.each(['refund', 'X', null, 3])('refuses %p', (v) => expect(failure(() => parseReason(v)).message).toBe('Choose what went wrong.'));
});

describe('parseOutcome', () => {
  it('accepts an outcome', () => expect(parseOutcome('REPLACED')).toBe('REPLACED'));
  it.each(['replaced', 'X', undefined])('refuses %p', (v) => expect(failure(() => parseOutcome(v)).message).toBe('Choose an outcome.'));
});
