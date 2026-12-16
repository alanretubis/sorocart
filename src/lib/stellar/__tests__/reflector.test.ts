/** @jest-environment node */
import { nativeToScVal, rpc, scValToNative, type Transaction, TransactionBuilder, Networks } from '@stellar/stellar-sdk';
import { readRates } from '../reflector';

// Each test starts a day later, so nothing kept by an earlier one is still used.
let NOW = new Date('2026-12-16T12:00:00Z');
let fresh: number;
// What the oracle holds: 14 decimals, and the time of each price in seconds.
let prices: Record<string, { price: bigint; timestamp: bigint } | null>;
let calls: string[];
let simulate: jest.SpyInstance;

beforeEach(() => {
  NOW = new Date(NOW.getTime() + 86_400_000);
  fresh = Math.floor(NOW.getTime() / 1000) - 120;
  jest.useFakeTimers({ now: NOW, doNotFake: ['nextTick', 'setImmediate', 'queueMicrotask'] });
  delete process.env.APPROXIMATE_PRICES;
  calls = [];
  prices = {
    XLM: { price: BigInt('11506407117470'), timestamp: BigInt(fresh) }, USDC: { price: BigInt('99981369964332'), timestamp: BigInt(fresh) },
    EUR: { price: BigInt('107314511844531'), timestamp: BigInt(fresh) }, BRL: { price: BigInt('17285697705458'), timestamp: BigInt(fresh) },
  };
  simulate = jest.spyOn(rpc.Server.prototype, 'simulateTransaction').mockImplementation(async (tx) => {
    const operation = (TransactionBuilder.fromXDR(tx.toXDR(), Networks.TESTNET) as Transaction).operations[0];
    const { functionName, args } = (operation as unknown as { func: { invokeContract: { functionName: { bytes: Uint8Array }; args: Parameters<typeof scValToNative>[0][] } } }).func.invokeContract;
    const [, code] = scValToNative(args[0]) as [string, string];
    calls.push(`${Buffer.from(functionName.bytes).toString()} ${code}`);
    return { result: { retval: nativeToScVal(prices[code] ?? null) }, transactionData: {} } as never;
  });
});
afterEach(() => { jest.useRealTimers(); simulate.mockRestore(); });

test('reads dollar prices of XLM and USDC, and the currencies that have a rate', async () => {
  const rates = await readRates();
  expect(rates!.assets.XLM).toBeCloseTo(0.1150640711747, 10);
  expect(rates!.assets.USDC).toBeCloseTo(0.99981369964332, 10);
  expect(rates!.currencies).toEqual({ EUR: expect.closeTo(1.07314511844531, 10), BRL: expect.closeTo(0.17285697705458, 10) });
  expect(calls).toContain('lastprice XLM');
});

test('reads once for five minutes, also when asked twice at the same moment', async () => {
  await Promise.all([readRates(), readRates()]);
  const first = calls.length;
  jest.setSystemTime(NOW.getTime() + 4 * 60_000);
  await readRates();
  expect(calls).toHaveLength(first);
  jest.setSystemTime(NOW.getTime() + 6 * 60_000);
  await readRates();
  expect(calls).toHaveLength(first * 2);
});

test('leaves out a price more than an hour old, or not above zero', async () => {
  prices.XLM = { price: BigInt('11506407117470'), timestamp: BigInt(fresh - 3600) };
  prices.EUR = { price: BigInt('0'), timestamp: BigInt(fresh) };
  const rates = await readRates();
  expect(rates!.assets).toEqual({ USDC: expect.any(Number) });
  expect(rates!.currencies.EUR).toBeUndefined();
});

test('answers null, and tries again soon, when the network fails', async () => {
  simulate.mockRejectedValue(new Error('offline'));
  await expect(readRates()).resolves.toBeNull();
  const failed = simulate.mock.calls.length;
  await readRates();
  expect(simulate.mock.calls).toHaveLength(failed);
  jest.setSystemTime(NOW.getTime() + 31_000);
  await readRates();
  expect(simulate.mock.calls.length).toBeGreaterThan(failed);
});

test('asks nobody when approximate prices are turned off', async () => {
  process.env.APPROXIMATE_PRICES = 'off';
  await expect(readRates()).resolves.toBeNull();
  expect(simulate).not.toHaveBeenCalled();
});
