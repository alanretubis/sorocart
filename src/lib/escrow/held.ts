import * as sdk from '@stellar/stellar-sdk';
import type { HeldPaymentIntent, Prisma } from '@prisma/client';
import { ApiError } from '@/lib/auth/http';
import { prisma } from '@/lib/db/prisma';
import { formatMoney } from '@/lib/money';
import { fetchAccountStatus } from '@/lib/stellar/horizon';
import { NETWORK_PASSPHRASE, usdcIssuer } from '@/lib/stellar/paymentConfig';
import { recordIncomingPayment } from '@/lib/stellar/paymentClaims';
import { recordCommission } from '@/lib/platformAdmin/commission';
import { checkCall, toUnits, UnexpectedTransaction, type ExpectedCall } from './checkCall';
import { readEscrow, usdcContractOf, type EscrowState } from './contract';
import { escrowConfig, EscrowError, prepare, send, type EscrowConfig } from './service';
import { RELEASE_AFTER_DAYS } from './view';

const MAX_CONTRACTS = 5;
const DAY_MS = 24 * 60 * 60 * 1000;
// Longer than the slowest run of steps, so two servers never work on one contract together.
const WORK_MS = 2 * 60 * 1000;
const PATH = '/escrow/single-release';

const UNAVAILABLE = "Held payments aren't available right now. Please try again later.";
const TRY_AGAIN = "The payment service didn't answer. Nothing was paid twice. Please try again in a moment.";
const CHANGED = 'This order has changed. Reload to see the latest.';

export interface OrderKey { accountId: string; storeId: string; number: number }

const SELECT = {
  id: true, storeId: true, status: true, paymentStatus: true, total: true, assetCode: true, paidTxHash: true, heldPayment: true,
  store: { select: { paymentAddress: true, user: { select: { publicKey: true } } } },
} satisfies Prisma.OrderSelect;
type Row = Prisma.OrderGetPayload<{ select: typeof SELECT }>;
type HeldOrder = Row & { heldPayment: NonNullable<Row['heldPayment']> };

function settings(): { config: EscrowConfig; usdcContract: string } {
  const config = escrowConfig(), issuer = usdcIssuer();
  if (!config || !issuer) throw new ApiError(503, UNAVAILABLE);
  return { config, usdcContract: usdcContractOf(issuer) };
}

// Whether a store can hold payments here at all.
export const holdingAvailable = () => escrowConfig() !== null && usdcIssuer() !== null;

const amountOf = (order: { total: Prisma.Decimal }) => formatMoney(order.total);

async function load(where: Prisma.OrderWhereInput): Promise<HeldOrder | null> {
  const order = await prisma.order.findFirst({ where, select: SELECT });
  return order?.heldPayment ? (order as HeldOrder) : null;
}
async function loadOwn(key: OrderKey): Promise<HeldOrder> {
  const order = await load({ storeId: key.storeId, accountId: key.accountId, number: key.number });
  if (!order) throw new ApiError(404, 'Order not found');
  return order;
}

// Runs `work` while no other request works on this order's contract. Answers null when one does.
async function alone<T>(orderId: string, work: () => Promise<T>): Promise<T | null> {
  const now = new Date(), until = new Date(now.getTime() + WORK_MS);
  const claim = await prisma.heldPayment.updateMany({
    where: { orderId, OR: [{ workingUntil: null }, { workingUntil: { lt: now } }] }, data: { workingUntil: until },
  });
  if (claim.count !== 1) return null;
  try { return await work(); } finally {
    await prisma.heldPayment.updateMany({ where: { orderId, workingUntil: until }, data: { workingUntil: null } });
  }
}

// A problem with the service, in words. Anything else is passed on.
function explain(error: unknown, refused: string): never {
  if (error instanceof EscrowError) throw new ApiError(error.unknown ? 503 : 400, error.unknown ? TRY_AGAIN : refused);
  if (error instanceof UnexpectedTransaction) throw new ApiError(502, error.message);
  throw error;
}

// ---- The shopper pays --------------------------------------------------------------------------------------------

// The transaction that pays this order into its holding contract, for the shopper's wallet to sign. Makes the contract
// first when the order has none for this wallet.
export async function prepareFunding(key: OrderKey, address: unknown): Promise<{ transaction: string; contractId: string; usdcContract: string; amount: string }> {
  const { config, usdcContract } = settings();
  if (typeof address !== 'string' || !sdk.StrKey.isValidEd25519PublicKey(address)) throw new ApiError(400, 'Choose a Stellar wallet.');
  const order = await loadOwn(key);
  if (order.status !== 'PENDING' || order.heldPayment.status !== 'WAITING') throw new ApiError(409, CHANGED);
  const receiver = order.store.paymentAddress ?? order.store.user.publicKey;
  const account = receiver ? await fetchAccountStatus(receiver) : null;
  if (!receiver || account?.exists === false || account?.usdcTrustline === false) throw new ApiError(409, "The store can't receive USDC yet. Please contact the store.");

  const { contractId, shopperAddress, receiver: agreed } = order.heldPayment;
  let contract = contractId;
  try {
    // A contract that already holds the money is never replaced: the shopper would pay twice.
    if (contract && (await readEscrow(config, contract)).balance > BigInt(0)) {
      await refreshHeldPayment(order.id);
      throw new ApiError(409, 'Your payment already arrived. Reload to see the latest.');
    }
    if (!contract || shopperAddress !== address || agreed !== receiver) {
      contract = await alone(order.id, () => makeContract(config, usdcContract, order, address, receiver));
      if (!contract) throw new ApiError(409, 'Your payment is already being prepared. Please try again in a moment.');
    }
    const amount = amountOf(order);
    const transaction = await prepare(config, `${PATH}/fund-escrow`, { contractId: contract, signer: address, amount: Number(amount) });
    checkCall(sdk, transaction, { call: 'fund', signer: address, contractId: contract, usdcContract, amount });
    return { transaction, contractId: contract, usdcContract, amount };
  } catch (error) {
    return explain(error, "The payment couldn't be prepared. Check that your wallet holds enough USDC, then try again.");
  }
}

async function makeContract(config: EscrowConfig, usdcContract: string, order: HeldOrder, shopper: string, receiver: string): Promise<string> {
  const counted = await prisma.heldPayment.updateMany({ where: { orderId: order.id, contractsMade: { lt: MAX_CONTRACTS } }, data: { contractsMade: { increment: 1 } } });
  if (counted.count !== 1) throw new ApiError(409, 'This order has been tried with too many wallets. Please contact the store.');
  const platform = config.platform.publicKey(), resolver = config.resolver.publicKey();
  const unsigned = await prepare(config, '/deployer/single-release', {
    signer: platform, engagementId: order.id, title: 'SoroCart order', description: 'Paid to the store when the shopper accepts delivery',
    roles: { approver: shopper, serviceProvider: receiver, platformAddress: platform, releaseSigner: platform, disputeResolver: resolver, receiver },
    amount: Number(amountOf(order)), platformFee: 0, milestones: [{ description: 'Order delivered' }],
    trustline: { symbol: 'USDC', address: usdcIssuer() },
  });
  const contractId = await send(config, sign(checkDeploy(unsigned, platform), config.platform));
  if (!contractId) throw new EscrowError(true, 'The payment service did not name the contract');
  // The network has the last word on what was made, before anyone pays into it.
  const made = await readEscrow(config, contractId);
  const { roles } = made;
  const right = made.reference === order.id && made.amount === toUnits(amountOf(order)) && made.platformFee === 0 && made.usdcContract === usdcContract
    && roles.approver === shopper && roles.receiver === receiver && roles.platform === platform && roles.releaseSigner === platform && roles.resolver === resolver
    && !made.approved && !made.disputed && !made.released && !made.resolved;
  if (!right) throw new UnexpectedTransaction();
  const saved = await prisma.heldPayment.updateMany({
    where: { orderId: order.id, status: 'WAITING', contractId: order.heldPayment.contractId }, data: { contractId, shopperAddress: shopper, receiver, fundTxHash: null },
  });
  if (saved.count !== 1) throw new ApiError(409, CHANGED);
  return contractId;
}

// The contract does not exist yet, so only the outline can be checked here; `makeContract` reads the result back.
function checkDeploy(transaction: string, signer: string): sdk.Transaction {
  const tx = sdk.TransactionBuilder.fromXDR(transaction, NETWORK_PASSPHRASE);
  const operation = tx.operations[0];
  const calls = (call: { function: sdk.xdr.SorobanAuthorizedFunction; subInvocations: unknown[] }): boolean =>
    call.subInvocations.length === 0 && call.function.type === 'sorobanAuthorizedFunctionTypeContractFn'
    && new TextDecoder().decode(call.function.contractFn.functionName.bytes) === 'tw_new_single_release_escrow';
  if ('innerTransaction' in tx || tx.source !== signer || !(Number(tx.fee) <= 10_000_000) || tx.operations.length !== 1
    || operation.type !== 'invokeHostFunction' || operation.func.type !== 'hostFunctionTypeInvokeContract'
    || !(operation.auth ?? []).every((a) => a.credentials.type === 'sorobanCredentialsSourceAccount' && calls(a.rootInvocation))) throw new UnexpectedTransaction();
  return tx;
}

function sign(tx: sdk.Transaction, key: sdk.Keypair): string {
  tx.sign(key);
  return tx.toXDR();
}

// Sends the payment the shopper signed. Its hash is saved first, so a lost answer is matched when the order is next read.
export async function submitFunding(key: OrderKey, signed: unknown): Promise<void> {
  const { config, usdcContract } = settings();
  const order = await loadOwn(key);
  const { contractId, shopperAddress } = order.heldPayment;
  if (order.status !== 'PENDING' || order.heldPayment.status !== 'WAITING' || !contractId || !shopperAddress) throw new ApiError(409, CHANGED);
  try {
    const tx = checkCall(sdk, String(signed), { call: 'fund', signer: shopperAddress, contractId, usdcContract, amount: amountOf(order) });
    if ((await readEscrow(config, contractId)).balance > BigInt(0)) { await refreshHeldPayment(order.id); return; }
    const saved = await prisma.heldPayment.updateMany({
      where: { orderId: order.id, status: 'WAITING', contractId }, data: { fundTxHash: Buffer.from(tx.hash()).toString('hex') },
    });
    if (saved.count !== 1) throw new ApiError(409, CHANGED);
    await send(config, String(signed));
  } catch (error) {
    // An unclear answer is not a failure: the page keeps looking until the money shows up.
    if (!(error instanceof EscrowError && error.unknown)) explain(error, 'The payment was refused. Nothing was sent. Check that your wallet holds enough USDC, then try again.');
  }
  await refreshHeldPayment(order.id);
}

// ---- The shopper accepts -----------------------------------------------------------------------------------------

// The transaction that says the order arrived, for the same wallet that paid. Null when that is already on the network.
export async function prepareAcceptance(key: OrderKey): Promise<{ transaction: string; contractId: string; signer: string } | null> {
  const { config } = settings();
  const order = await loadOwn(key);
  const { contractId, shopperAddress } = acceptable(order);
  try {
    if ((await readEscrow(config, contractId)).approved) { await accepted(order.id); return null; }
    const transaction = await prepare(config, `${PATH}/approve-milestone`, { contractId, milestoneIndex: '0', approver: shopperAddress });
    checkCall(sdk, transaction, { call: 'approve', signer: shopperAddress, contractId });
    return { transaction, contractId, signer: shopperAddress };
  } catch (error) { return explain(error, "This couldn't be prepared. Please try again."); }
}

export async function submitAcceptance(key: OrderKey, signed: unknown): Promise<void> {
  const { config } = settings();
  const order = await loadOwn(key);
  const { contractId, shopperAddress } = acceptable(order);
  try {
    checkCall(sdk, String(signed), { call: 'approve', signer: shopperAddress, contractId });
    await send(config, String(signed)).catch((error) => { if (!(error instanceof EscrowError)) throw error; });
    if (!(await readEscrow(config, contractId)).approved) throw new EscrowError(true, 'Not on the network yet');
  } catch (error) { explain(error, 'This was refused. Please try again.'); }
  await accepted(order.id);
}

function acceptable(order: HeldOrder): { contractId: string; shopperAddress: string } {
  const { status, intent, contractId, shopperAddress } = order.heldPayment;
  if (order.status === 'CANCELLED' || status !== 'HELD' || intent || !contractId || !shopperAddress) throw new ApiError(409, CHANGED);
  return { contractId, shopperAddress };
}

async function accepted(orderId: string): Promise<void> {
  await prisma.$transaction(async (tx) => {
    // The order row first, like a cancel, so the two wait for each other instead of locking up.
    await tx.$queryRaw`SELECT "id" FROM "Order" WHERE "id" = ${orderId} FOR UPDATE`;
    if (!(await decide(tx, orderId, 'RELEASE'))) throw new ApiError(409, CHANGED);
    // An order that arrived is finished, even when the store forgot to say so.
    await tx.order.updateMany({ where: { id: orderId, status: 'PENDING' }, data: { status: 'FULFILLED', statusChangedAt: new Date() } });
  });
  await refreshHeldPayment(orderId);
}

// ---- Where the money goes ----------------------------------------------------------------------------------------

// Decides once. False when it was already decided, or nothing is held.
export async function decide(tx: Prisma.TransactionClient, orderId: string, intent: HeldPaymentIntent): Promise<boolean> {
  return (await tx.heldPayment.updateMany({ where: { orderId, status: 'HELD', intent: null }, data: { intent } })).count === 1;
}

// Brings the record up to date with the network and carries out what was decided. Safe to repeat and never throws: what
// could not be done now is done when the order is next opened.
export async function refreshHeldPayment(orderId: string, now: Date = new Date()): Promise<void> {
  const config = escrowConfig();
  if (!config) return;
  try {
    await prisma.heldPayment.updateMany({
      where: { orderId, status: 'HELD', intent: null, releaseAfter: { lte: now }, order: { status: 'FULFILLED', issues: { none: { status: { not: 'CLOSED' } } } } },
      data: { intent: 'RELEASE' },
    });
    await alone(orderId, async () => {
      let order = await load({ id: orderId });
      if (order?.heldPayment.status === 'WAITING') { await noticePayment(config, order, now); order = await load({ id: orderId }); }
      if (order?.heldPayment.status === 'HELD' && order.heldPayment.intent) await carryOut(config, order, now);
    });
  } catch { /* tried again on the next look */ }
}

async function noticePayment(config: EscrowConfig, order: HeldOrder, now: Date): Promise<void> {
  const { contractId, fundTxHash, releaseAfter } = order.heldPayment;
  if (!contractId || !fundTxHash || (await readEscrow(config, contractId)).balance < toUnits(amountOf(order))) return;
  // False when an earlier try already recorded it; the order then says it is paid.
  await recordIncomingPayment({ orderId: order.id, storeId: order.storeId, hash: fundTxHash, amount: amountOf(order), at: now, allowExtra: false, held: true });
  const full = new Date(now.getTime() + RELEASE_AFTER_DAYS * DAY_MS);
  await prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT "id" FROM "Order" WHERE "id" = ${order.id} FOR UPDATE`;
    const current = await tx.order.findUnique({ where: { id: order.id }, select: { status: true, paymentStatus: true } });
    if (current?.paymentStatus !== 'PAID') return;
    await tx.heldPayment.updateMany({ where: { orderId: order.id, status: 'WAITING' }, data: {
      status: 'HELD',
      // It landed after the store cancelled: straight back.
      ...(current.status === 'CANCELLED' && { intent: 'REFUND' as const }),
      ...(releaseAfter && { releaseAfter: full }),
    } });
  });
}

async function carryOut(config: EscrowConfig, order: HeldOrder, now: Date): Promise<void> {
  const { orderId, contractId, shopperAddress, receiver, intent } = order.heldPayment;
  if (!contractId || !shopperAddress || !receiver) return;
  const amount = amountOf(order);
  const platform = config.platform.publicKey(), resolver = config.resolver.publicKey();
  const step = async (path: string, body: object, expected: ExpectedCall, key: sdk.Keypair, payout: boolean) => {
    const tx = checkCall(sdk, await prepare(config, `${PATH}/${path}`, { contractId, ...body }), expected);
    if (payout) await prisma.heldPayment.update({ where: { orderId }, data: { payoutTxHash: Buffer.from(tx.hash()).toString('hex') } });
    await send(config, sign(tx, key));
  };
  let state: EscrowState = await readEscrow(config, contractId);
  if (!state.released && !state.resolved) {
    if (intent === 'RELEASE' && state.approved && !state.disputed) {
      await step('release-funds', { releaseSigner: platform }, { call: 'release', signer: platform, contractId }, config.platform, true);
    } else {
      // Without the shopper's acceptance, the contract pays out only by settling a dispute.
      if (!state.disputed) await step('dispute-escrow', { signer: platform }, { call: 'dispute', signer: platform, contractId }, config.platform, false);
      const to = intent === 'REFUND' ? shopperAddress : receiver;
      await step('resolve-dispute', { disputeResolver: resolver, distributions: [{ address: to, amount: Number(amount) }] },
        { call: 'resolve', signer: resolver, contractId, to, amount }, config.resolver, true);
    }
    state = await readEscrow(config, contractId);
  }
  if (!state.released && !state.resolved) return;
  const toStore = state.released || intent === 'RELEASE';
  await prisma.$transaction(async (tx) => {
    const done = await tx.heldPayment.updateMany({ where: { orderId, status: 'HELD' }, data: { status: toStore ? 'RELEASED' : 'REFUNDED', settledAt: now } });
    if (done.count === 1 && toStore && order.paidTxHash) await recordCommission(tx, order, { hash: order.paidTxHash, amount, at: now });
  });
}

// Held payments with something left to do, oldest first, for the lists. A few at a time: the rest follow on later looks.
export async function refreshHeldPayments(where: { storeId: string; accountId?: string }, now: Date = new Date()): Promise<void> {
  if (!holdingAvailable()) return;
  const due = await prisma.heldPayment.findMany({
    where: { order: where, OR: [{ status: 'WAITING', fundTxHash: { not: null } }, { status: 'HELD', intent: { not: null } }, { status: 'HELD', releaseAfter: { lte: now } }] },
    orderBy: { updatedAt: 'asc' }, take: 5, select: { orderId: true },
  }).catch(() => []);
  await Promise.all(due.map(({ orderId }) => refreshHeldPayment(orderId, now)));
}
