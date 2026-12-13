'use client';

import React, { useEffect, useRef, useState } from 'react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import type { OwnerOrderView, OrderStatusName } from '@/lib/ownerOrders';
import { explorerTxUrl } from '@/lib/stellar/explorer';
import { OrderDetails } from '@/components/builder/OrderDetails';
import type { RefundDraft } from '@/components/builder/RefundRecordForm';
import { duplicateLabel, outstandingDuplicates, primaryRefund, type RefundSummary } from '@/lib/refunds/types';

interface Props {
  orders: OwnerOrderView[];
  isLoading: boolean;
  truncated: boolean;
  onFulfill: (number: number) => Promise<void>;
  onCancel: (number: number) => Promise<void>;
  // The filter pressed on arrival: ISSUES from the builder's Issues link (/orders?filter=issues).
  initialFilter?: OrdersFilter;
  // The signed-in owner, so an issue response for a wallet that has since changed is dropped.
  publicKey?: string | null;
  // The store these orders belong to (null: the owner's first store); order numbers repeat across stores.
  storeId?: string | null;
  // An order's issue thread was opened (and marked read on the server).
  onIssueRead?: (number: number) => void;
  // Signs the owner in again when their session expires while they record a refund.
  onVerifyWallet?: () => Promise<string | null>;
}

export type OrdersFilter = 'ALL' | OrderStatusName | 'ISSUES';
const FILTERS: { value: OrdersFilter; label: string }[] = [
  { value: 'ALL', label: 'All' }, { value: 'PENDING', label: 'Pending' }, { value: 'FULFILLED', label: 'Fulfilled' }, { value: 'CANCELLED', label: 'Cancelled' },
  { value: 'ISSUES', label: 'Issues' },
];
// The Issues filter: orders whose issue is still open or awaiting the shopper (OPEN or PROPOSED).
const hasLiveIssue = (o: OwnerOrderView) => o.issue !== null && o.issue.status !== 'CLOSED';
const matches = (f: OrdersFilter, o: OwnerOrderView) => (f === 'ALL' ? true : f === 'ISSUES' ? hasLiveIssue(o) : o.status === f);
const STATUS_LABEL: Record<OrderStatusName, string> = { PENDING: 'Pending', FULFILLED: 'Fulfilled', CANCELLED: 'Cancelled' };
// Text always names the status; the colour is only a second cue.
const STATUS_CLASS: Record<OrderStatusName, string> = {
  PENDING: 'bg-amber-100 text-amber-900',
  FULFILLED: 'bg-green-100 text-green-900',
  CANCELLED: 'bg-slate-200 text-slate-800',
};

export function OrdersPanel({ orders, isLoading, truncated, onFulfill, onCancel, initialFilter = 'ALL', publicKey = null, storeId = null, onIssueRead, onVerifyWallet }: Props) {
  const [filter, setFilter] = useState<OrdersFilter>(initialFilter);
  const [openOrder, setOpenOrder] = useState<number | null>(null);
  const [busy, setBusy] = useState<number | null>(null);
  const [problem, setProblem] = useState<{ number: number; message: string } | null>(null);
  const [refunds, setRefunds] = useState<Record<number, RefundSummary>>({});
  // Refunds being entered outlive their card, which a filter can remove. Keys include the wallet.
  const drafts = useRef(new Map<string, RefundDraft>());
  useEffect(() => { setRefunds({}); setOpenOrder(null); }, [publicKey, storeId]);

  if (isLoading) return <div role="status" className="text-sm text-slate-600 dark:text-slate-400">Loading orders...</div>;

  const count = (f: OrdersFilter) => orders.filter((o) => matches(f, o)).length;
  const shown = orders.filter((o) => matches(filter, o)).map((o) => {
    const local = refunds[o.number];
    if (!local || (o.refunds && local.records.length <= o.refunds.records.length)) return o;
    // The server's list is older than the refund just recorded, but may know payments reported since.
    const missing = (o.refunds?.payments ?? []).filter((p) => !local.payments.some((l) => l.hash === p.hash));
    return { ...o, refunds: missing.length ? { ...local, payments: [...local.payments, ...missing] } : local };
  });

  const run = async (number: number, action: () => Promise<void>, done: string) => {
    setBusy(number);
    setProblem(null);
    try {
      await action();
      toast.success(done);
    } catch (error) {
      setProblem({ number, message: error instanceof Error ? error.message : 'Failed to update the order' });
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className="flex flex-col gap-4">
      <div role="group" aria-label="Filter orders" className="flex flex-wrap gap-2">
        {FILTERS.map((f) => (
          <Button key={f.value} type="button" size="sm" variant={filter === f.value ? 'default' : 'outline'} aria-pressed={filter === f.value} onClick={() => setFilter(f.value)}>
            {`${f.label} (${count(f.value)})`}
          </Button>
        ))}
      </div>
      {truncated && <p className="text-sm text-slate-600 dark:text-slate-400">Showing the newest 200 orders.</p>}
      {orders.length === 0 ? (
        <p className="text-sm text-slate-600 dark:text-slate-400">No orders yet.</p>
      ) : shown.length === 0 ? (
        <p className="text-sm text-slate-600 dark:text-slate-400">{filter === 'ISSUES' ? 'No orders with an open issue.' : `No ${filter.toLowerCase()} orders.`}</p>
      ) : (
        <ul className="flex flex-col gap-4">
          {shown.map((order) => (
            <li key={order.number}>
             <article aria-labelledby={`order-${order.number}`} className="rounded-lg border border-slate-200 bg-white p-4 text-slate-900 shadow-sm dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 id={`order-${order.number}`} className="text-lg font-semibold">{`Order #${order.number}`}</h2>
                <span className={`rounded px-2 py-0.5 text-xs font-semibold ${STATUS_CLASS[order.status]}`}>{STATUS_LABEL[order.status]}</span>
              </div>
              <p className="text-xs text-slate-600 dark:text-slate-300">{new Date(order.createdAt).toLocaleString()}</p>
              <p className="mt-1 text-sm">
                {order.paymentStatus === 'PAID' ? (
                  <span className="rounded bg-green-100 px-2 py-0.5 text-xs font-semibold text-green-900">Paid</span>
                ) : order.payable ? (
                  <span className="rounded bg-slate-200 px-2 py-0.5 text-xs font-semibold text-slate-800">Unpaid</span>
                ) : (
                  <span className="text-xs text-slate-600 dark:text-slate-300">Payment arranged with the store.</span>
                )}
              </p>
              {outstandingDuplicates(order.extraTxHashes, order.refunds).length > 0 && (
                <div className="mt-1 text-sm">
                  <p className="font-semibold text-red-700 dark:text-red-300">Paid more than once — refund due</p>
                  <ul className="flex flex-col gap-1">
                    {outstandingDuplicates(order.extraTxHashes, order.refunds).map((h) => (
                      <li key={h} className="[overflow-wrap:anywhere]">{duplicateLabel(h, order.assetCode, order.refunds)} · <a href={explorerTxUrl('testnet', h)} target="_blank" rel="noopener noreferrer" className="underline underline-offset-2">{order.extraTxHashes.length > 1 ? `View transaction ${order.extraTxHashes.indexOf(h) + 1}` : 'View transaction'}</a></li>
                    ))}
                  </ul>
                </div>
              )}
              {order.status === 'CANCELLED' && order.paymentStatus === 'PAID' && primaryRefund(order.refunds)?.state !== 'FULL' && (
                <p className="mt-1 text-sm font-semibold text-red-700 dark:text-red-300">{primaryRefund(order.refunds)?.state === 'PARTIAL' ? `Cancelled but paid. Refund remaining: ${primaryRefund(order.refunds)?.remaining} ${order.assetCode}.` : 'Cancelled but paid. Refund the shopper.'}</p>
              )}
              <p className="mt-1 break-words font-semibold">{`Total: ${order.total} ${order.assetCode}`}</p>
              {hasLiveIssue(order) && <p className="mt-1 text-sm font-medium">{order.issue?.unread ? 'New issue reply' : 'Open order issue'}</p>}
              <Button type="button" variant="outline" className="mt-3 h-12 dark:border-slate-400 dark:bg-slate-900 dark:text-slate-100 dark:hover:bg-slate-700 dark:hover:text-slate-100 md:h-9" aria-expanded={openOrder === order.number}
                aria-controls={`order-details-${order.number}`} onClick={() => setOpenOrder(openOrder === order.number ? null : order.number)}>
                {openOrder === order.number ? `Hide order #${order.number}` : `View order #${order.number}`}
              </Button>
              <div id={`order-details-${order.number}`} hidden={openOrder !== order.number}>
                {openOrder === order.number && (
                  <OrderDetails order={order} publicKey={publicKey} storeId={storeId} busy={busy === order.number}
                    error={problem?.number === order.number ? problem.message : undefined}
                    drafts={drafts.current}
                    onFulfill={() => { void run(order.number, () => onFulfill(order.number), `Order #${order.number} fulfilled`); }}
                    onCancel={() => { void run(order.number, () => onCancel(order.number), `Order #${order.number} cancelled`); }}
                    onIssueRead={onIssueRead} onVerifyWallet={onVerifyWallet}
                    onRecorded={(summary) => setRefunds((old) => ({ ...old, [order.number]: summary }))}
                  />
                )}
              </div>
             </article>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
