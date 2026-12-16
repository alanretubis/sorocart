import { createHash } from 'node:crypto';
import { Prisma } from '@prisma/client';
import { ApiError } from '@/lib/auth/http';
import { prisma } from '@/lib/db/prisma';
import { adminStore, date, retrySerializable, text } from './billing';
import { assetAmount, atoms, statementBalance } from './statementAmounts';

const ZERO = BigInt(0);
const PAGE_SIZE = 10;
const paymentOrder = [{ recordedAt: 'asc' }, { id: 'asc' }] satisfies Prisma.CommissionStatementPaymentOrderByWithRelationInput[];

const idOnly = { id: true } as const;
const statementStore = { id: true, name: true, handle: true, user: { select: { publicKey: true, email: true } } } as const;
// How a statement names the store's owner: the account's wallet, or its email while it has no wallet.
const ownerLabel = (user: { publicKey: string | null; email: string | null }) => user.publicKey ?? user.email;

// The statement is for the store named by `input.storeId`; a wallet in the input is ignored.
async function preview(tx: Prisma.TransactionClient, input: Record<string, unknown>, now: Date) {
  const { asset, month } = input;
  if (asset !== 'XLM' && asset !== 'USDC') throw new ApiError(400, 'Choose XLM or USDC.');
  if (typeof month !== 'string' || !/^\d{4}-\d{2}$/.test(month)) throw new ApiError(400, 'Choose a UTC billing month.');
  const periodStart = date(`${month}-01`, 'billing month');
  const periodEnd = new Date(periodStart);
  periodEnd.setUTCMonth(periodEnd.getUTCMonth() + 1);
  if (periodEnd > now) throw new ApiError(400, 'Choose a closed UTC billing month.');

  const store = await adminStore(tx, input, statementStore);
  const previous = await tx.commissionStatement.findFirst({
    where: { storeId: store.id, assetCode: asset }, orderBy: { periodStart: 'desc' },
    select: { id: true, periodStart: true, netAmount: true },
  });
  if (previous && periodStart <= previous.periodStart) {
    throw new ApiError(409, 'Choose a billing month after this store’s last statement for the asset.');
  }

  const scope = { assetCode: asset, order: { storeId: store.id }, paidAt: { lt: periodEnd } };
  const [charges, refunds] = await Promise.all([
    tx.merchantCommission.findMany({
      where: { ...scope, statementLine: null }, orderBy: { id: 'asc' },
      select: { id: true, originalFee: true, paidAt: true, paidTxHash: true, order: { select: { number: true } } },
    }),
    tx.commissionRefundCredit.findMany({
      where: { commission: scope, statementLine: null, recordedAt: { lt: periodEnd } }, orderBy: { id: 'asc' },
      select: {
        id: true, amount: true, recordedAt: true, refund: { select: { refundTxHash: true } },
        commission: { select: { order: { select: { number: true } } } },
      },
    }),
  ]);
  const carried = previous?.netAmount.lt(0) ? -atoms(previous.netAmount.toFixed()) : ZERO;
  const carryFromId = carried > ZERO ? previous?.id : undefined;
  // A carry remains available across months with no new activity.
  if (!charges.length && !refunds.length) throw new ApiError(409, 'There are no unallocated fees or credits for this period.');

  const fees = charges.reduce((total, item) => total + atoms(item.originalFee.toFixed()), ZERO);
  const credits = refunds.reduce((total, item) => total + atoms(item.amount.toFixed()), ZERO);
  const lines = [
    ...charges.map((row) => ({
      commissionId: row.id, amount: row.originalFee.toFixed(), postedAt: row.paidAt,
      transactionHash: row.paidTxHash, orderNumber: row.order.number,
    })),
    ...refunds.map((row) => ({
      refundCreditId: row.id, amount: row.amount.negated().toFixed(), postedAt: row.recordedAt,
      transactionHash: row.refund.refundTxHash, orderNumber: row.commission.order.number,
    })),
  ];
  const totals = { fees: assetAmount(fees), credits: assetAmount(credits), carried: assetAmount(carried), netAmount: assetAmount(fees - credits - carried) };
  const snapshot = {
    storeId: store.id, assetCode: asset, periodStart, periodEnd, carryFromId,
    ...totals,
  };
  const token = createHash('sha256').update(JSON.stringify({ snapshot, lines })).digest('hex');
  return { snapshot, lines, token, month, storeName: store.name, handle: store.handle, wallet: ownerLabel(store.user) };
}

export async function previewStatement(input: Record<string, unknown>) {
  const { snapshot, lines, token, wallet, month, storeName, handle } = await prisma.$transaction(
    (tx) => preview(tx, input, new Date()), { isolationLevel: 'RepeatableRead' },
  );
  return {
    ...snapshot, token, wallet, month, storeName, handle, lineCount: lines.length,
    lines: lines.map((line) => ({
      id: 'commissionId' in line ? line.commissionId : line.refundCreditId,
      amount: line.amount, postedAt: line.postedAt, transactionHash: line.transactionHash, orderNumber: line.orderNumber,
    })),
  };
}

function amountInput(input: unknown) {
  if (typeof input !== 'string' || !/^\d{1,23}(\.\d{1,7})?$/.test(input) || atoms(input) <= ZERO) {
    throw new ApiError(400, 'Enter a positive amount with up to seven decimal places.');
  }
  return atoms(input);
}

export async function changeStatement(actor: string, input: Record<string, unknown>) {
  const reason = text(input.reason, 300, 'A reason');
  try {
    return await retrySerializable(async (tx) => {
      const audit = (action: string, targetId: string, details: Prisma.InputJsonObject) =>
        tx.platformAdminAudit.create({ data: { actor, action, targetId, reason, details } });
      const now = new Date();
      switch (input.action) {
        case 'issue': {
          const { snapshot, lines, token } = await preview(tx, input, now);
          if (token !== input.token) throw new ApiError(409, 'The statement changed. Preview it again before issuing.');
          const statement = await tx.commissionStatement.create({ data: { ...snapshot, lines: { createMany: { data: lines } } } });
          await audit('Commission statement issued', statement.id, {
            storeId: statement.storeId, asset: statement.assetCode, net: snapshot.netAmount,
            period: snapshot.periodStart.toISOString().slice(0, 7), lineCount: lines.length,
          });
          return { id: statement.id };
        }
        case 'recordPayment': {
          const store = await adminStore(tx, input, idOnly);
          const id = text(input.id, 100, 'A statement');
          const amount = amountInput(input.amount);
          const providedReference = text(input.reference, 120, 'A payment reference');
          const reference = /^[a-f0-9]{64}$/i.test(providedReference) ? providedReference.toLowerCase() : providedReference;
          const receivedOn = date(input.receivedOn, 'payment received date');
          if (receivedOn > now) throw new ApiError(400, 'Choose a payment date on or before today.');
          const statement = await tx.commissionStatement.findFirst({
            where: { id, storeId: store.id }, include: { payments: { where: { reversedAt: null } } },
          });
          if (!statement) throw new ApiError(404, 'Statement not found.');
          const remaining = atoms(statement.netAmount.toFixed()) - statement.payments.reduce((sum, row) => sum + atoms(row.amount.toFixed()), ZERO);
          if (amount > remaining) throw new ApiError(409, 'The payment exceeds the statement balance.');
          const used = await tx.commissionStatementPayment.findFirst({
            where: { reference, reversedAt: null, statement: { assetCode: statement.assetCode } }, select: { id: true },
          });
          if (used) throw new ApiError(409, 'This payment reference is already recorded for this asset.');
          const payment = await tx.commissionStatementPayment.create({ data: { statementId: id, amount: assetAmount(amount), reference, receivedOn } });
          await audit('Commission payment recorded', payment.id, { storeId: store.id, statementId: id, amount: assetAmount(amount), reference });
          return { id: payment.id };
        }
        case 'reversePayment': {
          const store = await adminStore(tx, input, idOnly);
          const id = text(input.id, 100, 'A payment');
          const changed = await tx.commissionStatementPayment.updateMany({
            where: { id, reversedAt: null, statement: { storeId: store.id } }, data: { reversedAt: now },
          });
          if (changed.count !== 1) throw new ApiError(409, 'This payment was already reversed or could not be found.');
          const payment = await tx.commissionStatementPayment.findUniqueOrThrow({ where: { id } });
          await audit('Commission payment reversed', id, { storeId: store.id, statementId: payment.statementId, amount: payment.amount.toFixed() });
          return { id };
        }
        default:
          throw new ApiError(400, 'Choose a commission statement action.');
      }
    });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && ['P2002', 'P2034'].includes(error.code)) {
      throw new ApiError(409, 'Another update changed the statement. Refresh and try again.');
    }
    throw error;
  }
}

// With `ownerStoreId` (a store the caller has verified the session wallet owns) only that store's statements are
// read and the query's `wallet` is ignored; null (an owner with no store yet) has no statements and reads nothing.
// Without it (platform admin) the query's `wallet` filters to every store that wallet owns.
export async function readStatements(query: URLSearchParams, ownerStoreId?: string | null) {
  const id = query.get('id');
  const rawPage = Number(query.get('page'));
  const page = Number.isSafeInteger(rawPage) && rawPage > 0 ? Math.min(rawPage, 100_000) : 1;
  if (ownerStoreId === null) {
    if (id) throw new ApiError(404, 'Statement not found.');
    return { statements: [], page, hasNext: false };
  }
  const wallet = ownerStoreId === undefined ? query.get('wallet')?.trim().slice(0, 56) : undefined;
  const where: Prisma.CommissionStatementWhereInput = ownerStoreId !== undefined ? { storeId: ownerStoreId }
    : wallet ? { store: { user: { publicKey: wallet } } } : {};
  if (id) {
    // AND keeps the scope and the id as separate conditions, so neither can overwrite the other.
    const detail = await prisma.commissionStatement.findFirst({
      where: { AND: [where, { id }] }, select: {
        lines: { orderBy: [{ postedAt: 'asc' }, { id: 'asc' }], select: { id: true, amount: true, orderNumber: true, transactionHash: true, postedAt: true } },
      },
    });
    if (!detail) throw new ApiError(404, 'Statement not found.');
    return { lines: detail.lines.map((row) => ({ ...row, amount: row.amount.toFixed() })) };
  }

  const rows = await prisma.commissionStatement.findMany({
    where, skip: (page - 1) * PAGE_SIZE, take: PAGE_SIZE + 1,
    orderBy: [{ issuedAt: 'desc' }, { id: 'desc' }],
    include: {
      payments: { orderBy: paymentOrder },
      store: { select: statementStore },
    },
  });
  const statements = rows.slice(0, PAGE_SIZE).map((row) => {
    const payments = row.payments.map(({ id: paymentId, amount, reference, receivedOn, reversedAt }) =>
      ({ id: paymentId, amount: amount.toFixed(), reference, receivedOn, reversedAt }));
    const netAmount = row.netAmount.toFixed();
    return {
      id: row.id, assetCode: row.assetCode, periodStart: row.periodStart, issuedAt: row.issuedAt,
      fees: row.fees.toFixed(), credits: row.credits.toFixed(), carried: row.carried.toFixed(), netAmount,
      storeId: row.store.id, storeName: row.store.name, handle: row.store.handle, wallet: ownerLabel(row.store.user), payments,
      ...statementBalance(netAmount, payments),
    };
  });
  return { statements, page, hasNext: rows.length > PAGE_SIZE };
}
