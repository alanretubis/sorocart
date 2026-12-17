/** @jest-environment node */
import { Prisma } from '@prisma/client';
import { Keypair } from '@stellar/stellar-sdk';

// One order in memory, and a pretend contract that keeps the real one's rules.
type Held = Record<string, unknown> & { status: string; intent: string | null };
const db: { order: Record<string, unknown> & { status: string; paymentStatus: string; issue?: string }; held: Held } = {} as never;
const passes = (where: Record<string, unknown>): boolean => Object.entries(where).every(([k, v]) => {
  if (k === 'OR') return (v as Record<string, unknown>[]).some(passes);
  if (k === 'order') return db.order.status === 'FULFILLED' && db.order.issue !== 'OPEN';
  const have = db.held[k];
  if (k === 'contractsMade') return (have as number) < 5;
  if (v && typeof v === 'object' && 'lt' in v) return have !== null && (have as Date) < (v.lt as Date);
  if (v && typeof v === 'object' && 'lte' in v) return have !== null && (have as Date) <= (v.lte as Date);
  return v instanceof Date ? (have as Date | null)?.getTime() === v.getTime() : have === v;
});
const client = {
  $queryRaw: jest.fn(),
  $transaction: (work: (tx: unknown) => unknown) => work(client),
  heldPayment: {
    updateMany: jest.fn(async ({ where, data }) => { if (!passes(where)) return { count: 0 }; Object.assign(db.held, data); return { count: 1 }; }),
    update: jest.fn(async ({ data }) => Object.assign(db.held, data)),
  },
  order: {
    findFirst: jest.fn(async ({ where }) => (where.accountId && where.accountId !== 'shopper-1' ? null : { ...db.order, heldPayment: { ...db.held } })),
    findUnique: jest.fn(async () => ({ ...db.order })),
    updateMany: jest.fn(async ({ where, data }) => { if (where.status && where.status !== db.order.status) return { count: 0 }; Object.assign(db.order, data); return { count: 1 }; }),
  },
};
jest.mock('@/lib/db/prisma', () => ({ prisma: new Proxy({}, { get: (_, k) => client[k as keyof typeof client] }) }));
jest.mock('@/lib/stellar/horizon', () => ({ fetchAccountStatus: jest.fn(async () => ({ exists: true, usdcTrustline: true })) }));
jest.mock('@/lib/stellar/paymentClaims', () => ({ recordIncomingPayment: jest.fn(async ({ hash }) => { Object.assign(db.order, { paymentStatus: 'PAID', paidTxHash: hash }); return 'settled'; }) }));
jest.mock('@/lib/platformAdmin/commission', () => ({ recordCommission: jest.fn() }));
jest.mock('../contract', () => ({ usdcContractOf: () => 'USDC-CONTRACT', readEscrow: jest.fn(async () => ({ ...chain })) }));
jest.mock('../checkCall', () => ({ ...jest.requireActual('../checkCall'), checkCall: jest.fn((_sdk, xdr: string) => ({ hash: () => Buffer.from(xdr.padEnd(32, '.').slice(0, 32)), sign: jest.fn(), toXDR: () => xdr })) }));
jest.mock('../service', () => ({ ...jest.requireActual('../service'), prepare: jest.fn(async (_c, path: string, body: object) => JSON.stringify({ path, body })), send: jest.fn(async (_c, xdr: string) => act(xdr)) }));

import { recordIncomingPayment } from '@/lib/stellar/paymentClaims';
import { recordCommission } from '@/lib/platformAdmin/commission';
import { checkCall } from '../checkCall';
import { escrowConfig, EscrowError, send } from '../service';
import { prepareAcceptance, prepareFunding, refreshHeldPayment, submitAcceptance, submitFunding } from '../held';

const SHOPPER = Keypair.random().publicKey(), STORE = Keypair.random().publicKey();
const AMOUNT = BigInt(15000000), NONE = BigInt(0);
const key = { accountId: 'shopper-1', storeId: 's1', number: 7 };
let chain: { approved: boolean; disputed: boolean; released: boolean; resolved: boolean; balance: bigint };
let paid: string[];

function act(xdr: string): null {
  const { path, body } = JSON.parse(xdr) as { path: string; body: { distributions?: { address: string }[] } };
  const open = !chain.released && !chain.resolved;
  const refuse = () => { throw new EscrowError(false, 'refused'); };
  if (path.endsWith('fund-escrow')) { chain.balance += AMOUNT; return null; }
  if (path.endsWith('approve-milestone')) { chain.approved = true; return null; }
  if (path.endsWith('dispute-escrow')) { if (!open || chain.disputed) refuse(); chain.disputed = true; return null; }
  if (path.endsWith('release-funds')) { if (!open || !chain.approved || chain.disputed || !chain.balance) refuse(); chain.released = true; chain.balance = NONE; paid.push(STORE); return null; }
  if (path.endsWith('resolve-dispute')) { if (!open || !chain.disputed || !chain.balance) refuse(); chain.resolved = true; chain.balance = NONE; paid.push(body.distributions![0].address); return null; }
  throw new Error(path);
}
const steps = () => (send as jest.Mock).mock.calls.map(([, xdr]) => JSON.parse(xdr).path.split('/').pop());
const env = { ...process.env };

beforeEach(() => {
  jest.clearAllMocks();
  Object.assign(process.env, { TRUSTLESS_WORK_API_KEY: 'k', ESCROW_SIGNER_SECRET: Keypair.random().secret(), STELLAR_USDC_ISSUER: STORE });
  chain = { approved: false, disputed: false, released: false, resolved: false, balance: NONE };
  paid = [];
  db.order = { id: 'o1', storeId: 's1', status: 'PENDING', paymentStatus: 'UNPAID', total: new Prisma.Decimal('1.5'), store: { paymentAddress: STORE, user: { publicKey: null } } };
  db.held = { orderId: 'o1', status: 'WAITING', contractId: 'C1', shopperAddress: SHOPPER, receiver: STORE, fundTxHash: null, intent: null, contractsMade: 0, releaseAfter: null, payoutTxHash: null, settledAt: null, workingUntil: null };
});
afterAll(() => { process.env = env; });

const pay = async () => { const { transaction } = await prepareFunding(key, SHOPPER); await submitFunding(key, transaction); };
const accept = async () => submitAcceptance(key, (await prepareAcceptance(key))!.transaction);

test('paid, accepted and released: the store is paid once', async () => {
  await pay();
  expect(db.held).toMatchObject({ status: 'HELD', intent: null });
  expect(recordIncomingPayment).toHaveBeenCalledWith(expect.objectContaining({ orderId: 'o1', hash: expect.stringMatching(/^[0-9a-f]{64}$/), amount: '1.50' }));
  await accept();
  expect(db.held).toMatchObject({ status: 'RELEASED', intent: 'RELEASE', workingUntil: null, payoutTxHash: expect.any(String) });
  expect(db.order.status).toBe('FULFILLED');
  await refreshHeldPayment('o1');
  expect(paid).toEqual([STORE]);
  expect(steps()).toEqual(['fund-escrow', 'approve-milestone', 'release-funds']);
  expect(recordCommission).toHaveBeenCalledTimes(1);
});

test('every transaction is checked before it is signed or sent', async () => {
  await pay();
  await accept();
  expect((checkCall as jest.Mock).mock.calls.map(([, , e]) => e.call)).toEqual(['fund', 'fund', 'approve', 'approve', 'release']);
});

test('a cancelled order goes back to the shopper', async () => {
  await pay();
  Object.assign(db.order, { status: 'CANCELLED' }); db.held.intent = 'REFUND';
  await refreshHeldPayment('o1');
  expect(paid).toEqual([SHOPPER]);
  expect(db.held.status).toBe('REFUNDED');
  expect(recordCommission).not.toHaveBeenCalled();
  await expect(prepareAcceptance(key)).rejects.toMatchObject({ status: 409 });
});

test('a payment that lands after the store cancelled goes back', async () => {
  db.held.fundTxHash = 'f'.repeat(64); chain.balance = AMOUNT; db.order.status = 'CANCELLED';
  await refreshHeldPayment('o1');
  expect(paid).toEqual([SHOPPER]);
  expect(db.held.status).toBe('REFUNDED');
});

test('a lost answer to the payment is noticed later, without paying again', async () => {
  (send as jest.Mock).mockImplementationOnce(async () => { throw new EscrowError(true, 'timeout'); });
  await pay();
  expect(db.held.status).toBe('WAITING');
  chain.balance = AMOUNT;
  await expect(prepareFunding(key, SHOPPER)).rejects.toMatchObject({ status: 409 });
  expect(db.held.status).toBe('HELD');
});

test('a refused payment says nothing was sent', async () => {
  (send as jest.Mock).mockImplementationOnce(async () => { throw new EscrowError(false, 'no'); });
  await expect(pay()).rejects.toMatchObject({ status: 400, message: expect.stringContaining('Nothing was sent') });
});

test('a release cut short is finished on the next look, and pays once', async () => {
  await pay();
  (send as jest.Mock).mockImplementationOnce(async (_c, x) => act(x)).mockImplementationOnce(async (_c, x) => { act(x); throw new EscrowError(true, 'timeout'); });
  await accept();
  expect(db.held).toMatchObject({ status: 'HELD', intent: 'RELEASE', workingUntil: null });
  await refreshHeldPayment('o1');
  expect(db.held.status).toBe('RELEASED');
  expect(paid).toEqual([STORE]);
});

test('a refund cut short between its two steps carries on', async () => {
  await pay();
  db.held.intent = 'REFUND'; chain.disputed = true;
  await refreshHeldPayment('o1');
  expect(steps().slice(1)).toEqual(['resolve-dispute']);
  expect(paid).toEqual([SHOPPER]);
});

describe('no answer from the shopper', () => {
  const later = new Date(Date.now() + 1000);
  beforeEach(async () => { await pay(); db.order.status = 'FULFILLED'; db.held.releaseAfter = new Date(); });
  test('pays the store once the time is up', async () => {
    await refreshHeldPayment('o1', later);
    expect(paid).toEqual([STORE]);
    expect(db.held.status).toBe('RELEASED');
  });
  test('not before', async () => {
    db.held.releaseAfter = new Date(Date.now() + 60_000);
    await refreshHeldPayment('o1', later);
    expect(paid).toEqual([]);
  });
  test('not while a problem is open', async () => {
    db.order.issue = 'OPEN';
    await refreshHeldPayment('o1', later);
    expect(paid).toEqual([]);
  });
});

test('two requests never work on one contract together', async () => {
  await pay();
  db.held.intent = 'REFUND'; db.held.workingUntil = new Date(Date.now() + 60_000);
  await refreshHeldPayment('o1');
  expect(paid).toEqual([]);
});

test("another shopper's order is not found, and nothing works without the settings", async () => {
  await expect(prepareFunding({ ...key, accountId: 'other' }, SHOPPER)).rejects.toMatchObject({ status: 404 });
  delete process.env.TRUSTLESS_WORK_API_KEY;
  expect(escrowConfig()).toBeNull();
  await expect(prepareFunding(key, SHOPPER)).rejects.toMatchObject({ status: 503 });
});
