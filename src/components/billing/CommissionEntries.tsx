import { formatDate, type CommissionEntryView, type CommissionTotalView } from '@/lib/platformAdmin/view';

export function CommissionEntries({ entries, totals, showStores = false }: {
  entries: CommissionEntryView[];
  totals: CommissionTotalView[];
  showStores?: boolean;
}) {
  return (
    <>
      {totals.length > 0 && (
        <dl className="my-3 flex flex-wrap gap-4 text-sm">
          {totals.map(({ assetCode, balance }) => (
            <div key={assetCode}>
              <dt className="text-muted-foreground">Net commissions · {assetCode}</dt>
              <dd className="font-semibold">{balance} {assetCode}</dd>
            </div>
          ))}
        </dl>
      )}
      {entries.length ? (
        <ul className="divide-y">
          {entries.map((entry) => (
            <li key={entry.id} className="space-y-1 py-3 text-sm">
              {showStores && (
                <div>
                  <p className="font-medium">{entry.order.store.name || 'Unnamed store'}</p>
                  <p className="break-all font-mono text-xs text-muted-foreground">{entry.order.store.user.publicKey}</p>
                </div>
              )}
              <p className="font-medium">Order #{entry.order.number} · {entry.balance} {entry.assetCode} net commission</p>
              <p>Paid {formatDate(entry.paidAt)} UTC · {entry.rateBps / 100}%</p>
              <details className="py-1">
                <summary className="cursor-pointer font-medium">Commission details</summary>
                <div className="space-y-2 pt-2">
                  <p>Order total {entry.payable} {entry.assetCode} · Original commission {entry.originalFee} {entry.assetCode}</p>
                  <p className="break-all">Payment transaction {entry.paidTxHash}</p>
                  {showStores && <p className="break-all">Billing policy ID {entry.policyId}</p>}
                  {entry.credits.length > 0 && (
                    <ul className="space-y-2 border-l pl-3" aria-label="Refund credits">
                      {entry.credits.map((credit) => (
                        <li key={credit.id} className="space-y-1">
                          <p>{credit.amount} {entry.assetCode} credit · {formatDate(credit.refund.refundedAt)} UTC</p>
                          <p className="break-all">Refund transaction {credit.refund.refundTxHash}</p>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              </details>
            </li>
          ))}
        </ul>
      ) : <p className="text-sm text-muted-foreground">No matching commission records.</p>}
    </>
  );
}
