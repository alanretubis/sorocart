'use client';

import React, { useState } from 'react';
import { Button } from '@/components/ui/button';
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription,
  AlertDialogFooter, AlertDialogHeader, AlertDialogTitle, AlertDialogTrigger,
} from '@/components/ui/alert-dialog';
import type { OwnerOrderView } from '@/lib/ownerOrders';
import type { GeoPoint } from '@/lib/shopper/location';
import { LocationMap } from '@/components/map/LocationMap';
import { osmLink } from '@/lib/map/mapConfig';
import { explorerTxUrl } from '@/lib/stellar/explorer';
import { OwnerIssueSection } from '@/components/builder/OwnerIssueSection';
import { RefundRecordForm, type RefundDraft } from '@/components/builder/RefundRecordForm';
import { primaryRefund, type RefundSummary } from '@/lib/refunds/types';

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

// What cancelling does. It never returns money, so a paid order says what is still owed.
function cancelWarning(order: OwnerOrderView): string {
  const stock = 'The items go back into stock.';
  const refund = primaryRefund(order.refunds);
  if (order.paymentStatus !== 'PAID' || refund?.state === 'FULL') return stock;
  const owed = refund?.state === 'PARTIAL' && refund.remaining ? refund.remaining : order.total;
  return `${stock} The shopper has paid, and cancelling does not refund them. You will still owe ${owed} ${order.assetCode}: send it from your wallet, then record it under Refund records on this order.`;
}

export function OrderDetails({ order, publicKey, storeId = null, busy, error, drafts, onFulfill, onCancel, onIssueRead, onVerifyWallet, onRecorded }: {
  order: OwnerOrderView;
  publicKey: string | null;
  // The order's store (null: the owner's first store).
  storeId?: string | null;
  busy: boolean;
  error?: string;
  drafts: Map<string, RefundDraft>;
  onFulfill: () => void;
  onCancel: () => void;
  onIssueRead?: (number: number) => void;
  onVerifyWallet?: () => Promise<string | null>;
  onRecorded: (summary: RefundSummary) => void;
}) {
  return (
    <div className="mt-3 rounded-md bg-white p-3 text-slate-900">
      {order.paidTxHash && (
        <p className="break-words text-sm">
          <a className="underline" href={explorerTxUrl('testnet', order.paidTxHash)} rel="noopener noreferrer" target="_blank">{`Transaction ${order.paidTxHash}`}</a>
          {order.paidAt && ` · ${new Date(order.paidAt).toLocaleString()}`}
        </p>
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
      <dl className="mt-3 grid gap-x-3 gap-y-1 text-sm sm:grid-cols-[max-content_1fr]">
        <dt className="font-medium">Name</dt><dd className="break-words">{order.name}</dd>
        <dt className="font-medium">Email</dt><dd className="break-words">{order.email}</dd>
        <dt className="font-medium">Phone</dt><dd className="break-words">{order.phone}</dd>
        <dt className="font-medium">Address</dt><dd className="whitespace-pre-line break-words">{order.address}</dd>
      </dl>
      {order.location && <OrderPin number={order.number} point={order.location} />}
      {order.status === 'PENDING' && (
        <div className="mt-3 flex flex-wrap gap-2">
          <Button type="button" size="sm" disabled={busy} aria-label={`Mark fulfilled: order #${order.number}`}
            onClick={onFulfill}>
            Mark fulfilled
          </Button>
          <AlertDialog>
            <AlertDialogTrigger asChild>
              <Button type="button" size="sm" variant="outline" disabled={busy} aria-label={`Cancel order #${order.number}`}
                className="border-red-200 text-red-700 hover:bg-red-50 hover:text-red-700">
                Cancel order
              </Button>
            </AlertDialogTrigger>
            <AlertDialogContent>
              <AlertDialogHeader>
                <AlertDialogTitle>{`Cancel order #${order.number}?`}</AlertDialogTitle>
                <AlertDialogDescription>{cancelWarning(order)}</AlertDialogDescription>
              </AlertDialogHeader>
              <AlertDialogFooter>
                <AlertDialogCancel>Keep order</AlertDialogCancel>
                <AlertDialogAction className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
                  onClick={onCancel}>
                  Cancel order
                </AlertDialogAction>
              </AlertDialogFooter>
            </AlertDialogContent>
          </AlertDialog>
        </div>
      )}
      {error && <p role="alert" className="mt-2 text-sm font-medium text-red-700">{error}</p>}
      {order.paymentStatus === 'PAID' && <RefundRecordForm key={`refunds-${publicKey}-${storeId ?? ''}-${order.number}`} publicKey={publicKey} storeId={storeId} number={order.number} initial={order.refunds} drafts={drafts} onVerifyWallet={onVerifyWallet} onRecorded={onRecorded} />}
      {order.issue && order.paymentStatus === 'PAID' && <a href={`#refunds-${order.number}`} className="mt-3 inline-block text-sm font-medium underline">View refund records for this issue</a>}
      {order.issue && <OwnerIssueSection key={`issue-${publicKey}-${storeId ?? ''}-${order.number}`} publicKey={publicKey} storeId={storeId} number={order.number} summary={order.issue} hasVerifiedRefunds={!!order.refunds?.records.length} onRead={onIssueRead} />}
    </div>
  );
}
