import React from 'react';
import { explorerTxUrl } from '@/lib/stellar/explorer';
import { paymentLabel, type RefundSummary } from '@/lib/refunds/types';

// Verified refunds, grouped under the payment they return. Shared by the owner's card and the shopper's order page.
export function RefundRecords({ summary }: { summary?: RefundSummary }) {
  if (!summary?.records.length) return <p className="mt-2 text-sm text-slate-600">No verified refund transaction recorded.</p>;
  return (
    <div className="mt-2 flex min-w-0 flex-col gap-3 text-sm">
      {summary.payments.filter((p) => p.state !== 'NONE').map((p) => (
        <div key={p.hash} className="min-w-0">
          <p className="break-words font-medium">
            {paymentLabel(p)}: {p.state === 'FULL' ? 'Refunded' : 'Partially refunded'}: {p.refunded} of {p.originalAmount}
            {p.state === 'PARTIAL' && ` (${p.remaining} remaining)`}
          </p>
          <ul aria-label={`Verified refund transactions: ${paymentLabel(p)}`} className="mt-1 flex flex-col gap-2">
            {summary.records.filter((r) => r.originalPaymentTxHash === p.hash).map((r) => (
              <li key={r.id} className="min-w-0 [overflow-wrap:anywhere]">
                <span>{`Verified refund: ${r.amount} ${r.assetCode} · `}</span>
                <time dateTime={r.refundedAt}>{new Date(r.refundedAt).toLocaleString()}</time>{' '}
                <a href={explorerTxUrl('testnet', r.refundTxHash)} target="_blank" rel="noopener noreferrer" className="font-medium underline underline-offset-2">View refund transaction<span className="sr-only"> {r.refundTxHash} (Stellar Testnet)</span></a>
              </li>
            ))}
          </ul>
        </div>
      ))}
    </div>
  );
}
