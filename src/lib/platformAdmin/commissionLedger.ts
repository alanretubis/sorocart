import { Prisma } from '@prisma/client';
import { prisma } from '@/lib/db/prisma';

const select = {
  id: true, policyId: true, rateBps: true, assetCode: true, paidTxHash: true, paidAt: true,
  payable: true, originalFee: true, balance: true,
  order: { select: { number: true, store: { select: { id: true, name: true, handle: true, user: { select: { publicKey: true, email: true } } } } } },
  credits: {
    orderBy: [{ recordedAt: 'asc' }, { id: 'asc' }],
    select: { id: true, amount: true, refund: { select: { refundTxHash: true, refundedAt: true } } },
  },
} satisfies Prisma.MerchantCommissionSelect;

function filterDate(value: string | null) {
  if (!value || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return undefined;
  const date = new Date(`${value}T00:00:00.000Z`);
  return Number.isFinite(date.getTime()) && date.toISOString().startsWith(value) ? date : undefined;
}

export function commissionFilter(query: URLSearchParams): Prisma.MerchantCommissionWhereInput {
  const store = query.get('commissionStore')?.trim().slice(0, 100);
  const asset = query.get('commissionAsset');
  const from = filterDate(query.get('commissionFrom'));
  const end = filterDate(query.get('commissionTo'));
  end?.setUTCDate(end.getUTCDate() + 1);
  return {
    ...(store && { order: { store: { OR: [
      { name: { contains: store, mode: 'insensitive' } },
      { handle: { contains: store.toLowerCase() } },
      { user: { publicKey: { contains: store.toUpperCase() } } },
    ] } } }),
    ...((asset === 'XLM' || asset === 'USDC') && { assetCode: asset }),
    ...((from || end) && { paidAt: { gte: from, lt: end } }),
  };
}

export async function readCommissionRows(where: Prisma.MerchantCommissionWhereInput, take: number, skip = 0) {
  const rows = await prisma.merchantCommission.findMany({
    where, take, skip, select, orderBy: [{ paidAt: 'desc' }, { id: 'desc' }],
  });
  return rows.map((row) => ({
    ...row, payable: row.payable.toFixed(), originalFee: row.originalFee.toFixed(), balance: row.balance.toFixed(),
    credits: row.credits.map((credit) => ({ ...credit, amount: credit.amount.toFixed() })),
  }));
}

export async function readCommissionTotals(where: Prisma.MerchantCommissionWhereInput) {
  const rows = await prisma.merchantCommission.groupBy({
    by: ['assetCode'], where, _sum: { balance: true }, orderBy: { assetCode: 'asc' },
  });
  return rows.map((row) => ({ assetCode: row.assetCode, balance: row._sum.balance?.toFixed() ?? '0' }));
}
