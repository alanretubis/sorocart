/** @jest-environment node */
import { register } from '@/instrumentation';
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
  expect(console.log).toHaveBeenCalledWith('store handles assigned: 3');
});

test('skips the edge runtime', async () => {
  process.env.NEXT_RUNTIME = 'edge';
  await register();
  expect(backfill).not.toHaveBeenCalled();
});

test('logs a failure instead of throwing', async () => {
  process.env.NEXT_RUNTIME = 'nodejs';
  backfill.mockRejectedValue(new Error('db down'));
  await expect(register()).resolves.toBeUndefined();
  expect(console.error).toHaveBeenCalled();
});
