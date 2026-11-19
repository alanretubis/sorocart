'use client';

import React, { useState } from 'react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription,
  AlertDialogFooter, AlertDialogHeader, AlertDialogTitle, AlertDialogTrigger,
} from '@/components/ui/alert-dialog';
import type { OwnerOrderView, OrderStatusName } from '@/lib/ownerOrders';
import type { GeoPoint } from '@/lib/shopper/location';
import { LocationMap } from '@/components/map/LocationMap';
import { osmLink } from '@/lib/map/mapConfig';
import { explorerTxUrl } from '@/lib/stellar/explorer';
import { OwnerIssueSection } from '@/components/builder/OwnerIssueSection';

// The delivery pin: a link for directions, and the map itself only when asked for (a list of up to 200
// orders must not load a map for each).
function OrderPin({ number, point }: { number: number; point: GeoPoint }) {
  const [open, setOpen] = useState(false);
  const id = `order-${number}-map`;
  return (
    <div className="mt-2 flex flex-col gap-2">
      <div className="flex flex-wrap items-center gap-3 text-sm">
        <a href={osmLink(point)} target="_blank" rel="noopener noreferrer" className="font-medium underline underline-offset-2">Open in OpenStreetMap</a>
        <Button type="button" size="sm" variant="outline" aria-expanded={open} aria-controls={id} onClick={() => setOpen((v) => !v)}>{open ? 'Hide map' : 'Show map'}</Button>
      </div>
      <div id={id}>{open && <div className="max-w-md"><LocationMap point={point} label={`Delivery location for order #${number}`} /></div>}</div>
    </div>
  );
}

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
  // An order's issue thread was opened (and marked read on the server).
  onIssueRead?: (number: number) => void;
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

export function OrdersPanel({ orders, isLoading, truncated, onFulfill, onCancel, initialFilter = 'ALL', publicKey = null, onIssueRead }: Props) {
  const [filter, setFilter] = useState<OrdersFilter>(initialFilter);
  const [busy, setBusy] = useState<number | null>(null);
  const [problem, setProblem] = useState<{ number: number; message: string } | null>(null);

  if (isLoading) return <div role="status" className="text-sm text-slate-600 dark:text-slate-400">Loading orders...</div>;

  const count = (f: OrdersFilter) => orders.filter((o) => matches(f, o)).length;
  const shown = orders.filter((o) => matches(filter, o));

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
             <article aria-labelledby={`order-${order.number}`} className="rounded-lg border border-slate-200 bg-white p-4 text-slate-900 shadow-sm">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 id={`order-${order.number}`} className="text-lg font-semibold">{`Order #${order.number}`}</h2>
                <span className={`rounded px-2 py-0.5 text-xs font-semibold ${STATUS_CLASS[order.status]}`}>{STATUS_LABEL[order.status]}</span>
              </div>
              <p className="text-xs text-slate-600">{new Date(order.createdAt).toLocaleString()}</p>
              <p className="mt-1 text-sm">
                {order.paymentStatus === 'PAID' ? (
                  <><span className="rounded bg-green-100 px-2 py-0.5 text-xs font-semibold text-green-900">Paid</span>
                    {order.paidTxHash && <span className="ml-2 break-all text-xs text-slate-600">{`Transaction ${order.paidTxHash}${order.paidAt ? ` · ${new Date(order.paidAt).toLocaleString()}` : ''}`}</span>}</>
                ) : order.payable ? (
                  <span className="rounded bg-slate-200 px-2 py-0.5 text-xs font-semibold text-slate-800">Unpaid</span>
                ) : (
                  <span className="text-xs text-slate-600">Payment arranged with the store.</span>
                )}
              </p>
              {order.extraTxHashes.length > 0 && (
                <div className="mt-1 text-sm">
                  <p className="font-semibold text-red-700">Paid more than once — refund due</p>
                  <ul className="flex flex-wrap gap-x-3">
                    {order.extraTxHashes.map((h, i) => (
                      <li key={h}><a href={explorerTxUrl('testnet', h)} target="_blank" rel="noopener noreferrer" className="underline underline-offset-2">{order.extraTxHashes.length > 1 ? `View transaction ${i + 1}` : 'View transaction'}</a></li>
                    ))}
                  </ul>
                </div>
              )}
              {order.status === 'CANCELLED' && order.paymentStatus === 'PAID' && (
                <p className="mt-1 text-sm font-semibold text-red-700">Cancelled but paid. Refund the shopper.</p>
              )}
              <ul className="mt-2 text-sm">
                {order.items.map((i, n) => <li key={n} className="break-words">{`${i.quantity} × ${i.name} — ${i.lineTotal} ${order.assetCode}`}</li>)}
              </ul>
              {order.discount && (
                <div className="mt-1 text-sm">
                  <p className="break-words">{`Subtotal ${order.subtotal} ${order.assetCode}`}</p>
                  <p className="flex flex-wrap justify-between gap-x-3"><span className="min-w-0 [overflow-wrap:anywhere]">{`Discount (${order.discount.code})`}</span><span className="break-words">{`−${order.discount.amount} ${order.assetCode}`}</span></p>
                </div>
              )}
              <p className="mt-1 break-words font-semibold">{`Total: ${order.total} ${order.assetCode}`}</p>
              <dl className="mt-3 grid gap-x-3 gap-y-1 text-sm sm:grid-cols-[max-content_1fr]">
                <dt className="font-medium">Name</dt><dd className="break-words">{order.name}</dd>
                <dt className="font-medium">Email</dt><dd className="break-words">{order.email}</dd>
                <dt className="font-medium">Phone</dt><dd className="break-words">{order.phone}</dd>
                <dt className="font-medium">Address</dt><dd className="whitespace-pre-line break-words">{order.address}</dd>
              </dl>
              {order.location && <OrderPin number={order.number} point={order.location} />}
              {order.status === 'PENDING' && (
                <div className="mt-3 flex flex-wrap gap-2">
                  <Button type="button" size="sm" disabled={busy === order.number} aria-label={`Mark fulfilled: order #${order.number}`}
                    onClick={() => { void run(order.number, () => onFulfill(order.number), `Order #${order.number} fulfilled`); }}>
                    Mark fulfilled
                  </Button>
                  <AlertDialog>
                    <AlertDialogTrigger asChild>
                      <Button type="button" size="sm" variant="outline" disabled={busy === order.number} aria-label={`Cancel order #${order.number}`}
                        className="border-red-200 text-red-700 hover:bg-red-50 hover:text-red-700">
                        Cancel order
                      </Button>
                    </AlertDialogTrigger>
                    <AlertDialogContent>
                      <AlertDialogHeader>
                        <AlertDialogTitle>{`Cancel order #${order.number}?`}</AlertDialogTitle>
                        <AlertDialogDescription>The items go back into stock.</AlertDialogDescription>
                      </AlertDialogHeader>
                      <AlertDialogFooter>
                        <AlertDialogCancel>Keep order</AlertDialogCancel>
                        <AlertDialogAction className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
                          onClick={() => { void run(order.number, () => onCancel(order.number), `Order #${order.number} cancelled`); }}>
                          Cancel order
                        </AlertDialogAction>
                      </AlertDialogFooter>
                    </AlertDialogContent>
                  </AlertDialog>
                </div>
              )}
              {problem?.number === order.number && <p role="alert" className="mt-2 text-sm font-medium text-red-700">{problem.message}</p>}
              {order.issue && <OwnerIssueSection publicKey={publicKey} number={order.number} summary={order.issue} onRead={onIssueRead} />}
             </article>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
