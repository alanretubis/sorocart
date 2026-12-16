/** @jest-environment node */
import { backfillRetryDelayMs, register } from '@/instrumentation';
import { backfillStoreHandles } from '@/lib/stores/backfill';

jest.mock('@/lib/stores/backfill', () => ({ backfillStoreHandles: jest.fn() }));

const backfill = jest.mocked(backfillStoreHandles);
const runtime = process.env.NEXT_RUNTIME;

beforeEach(() => {
  jest.resetAllMocks();
  jest.spyOn(console, 'log').mockImplementation(() => undefined);
  jest.spyOn(console, 'error').mockImplementation(() => undefined);
});
afterEach(() => {
  if (runtime === undefined) delete process.env.NEXT_RUNTIME;
  else process.env.NEXT_RUNTIME = runtime;
  jest.restoreAllMocks();
});

test('backfills store handles once on the Node.js runtime and logs the count', async () => {
  process.env.NEXT_RUNTIME = 'nodejs';
  backfill.mockResolvedValue({ assigned: 3 });
  await register();
  expect(backfill).toHaveBeenCalledTimes(1);
  expect(console.log).toHaveBeenCalledWith(expect.stringContaining('"message":"store handles assigned","assigned":3'));
});

test('skips the edge runtime', async () => {
  process.env.NEXT_RUNTIME = 'edge';
  await register();
  expect(backfill).not.toHaveBeenCalled();
});

test('logs a failure instead of throwing', async () => {
  jest.useFakeTimers();
  process.env.NEXT_RUNTIME = 'nodejs';
  backfill.mockRejectedValue(new Error('db down'));
  await expect(register()).resolves.toBeUndefined();
  expect(console.error).toHaveBeenCalled();
  jest.clearAllTimers();
  jest.useRealTimers();
});

test('retries a failed backfill in the background until it succeeds, then stops', async () => {
  jest.useFakeTimers();
  process.env.NEXT_RUNTIME = 'nodejs';
  backfill.mockRejectedValueOnce(new Error('db down')).mockRejectedValueOnce(new Error('still down')).mockResolvedValue({ assigned: 2 });
  await register();
  expect(backfill).toHaveBeenCalledTimes(1);
  expect(console.error).toHaveBeenCalledTimes(1);
  await jest.advanceTimersByTimeAsync(4_999);
  expect(backfill).toHaveBeenCalledTimes(1);
  await jest.advanceTimersByTimeAsync(1);
  expect(backfill).toHaveBeenCalledTimes(2);
  expect(console.error).toHaveBeenCalledTimes(2);
  await jest.advanceTimersByTimeAsync(10_000);
  expect(backfill).toHaveBeenCalledTimes(3);
  expect(console.log).toHaveBeenCalledWith(expect.stringContaining('"message":"store handles assigned","assigned":2'));
  expect(jest.getTimerCount()).toBe(0);
  await jest.advanceTimersByTimeAsync(10 * 60_000);
  expect(backfill).toHaveBeenCalledTimes(3);
  jest.useRealTimers();
});

test('the retry delay starts at 5 seconds, doubles and stays at 5 minutes', () => {
  expect([1, 2, 3, 4, 5, 6, 7, 20].map(backfillRetryDelayMs))
    .toEqual([5_000, 10_000, 20_000, 40_000, 80_000, 160_000, 300_000, 300_000]);
});
