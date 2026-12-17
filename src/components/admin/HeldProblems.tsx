import { HOLDING_FEE } from '@/lib/escrow/view';
import { authorName, REASONS } from '@/lib/issues/rules';
import { formatDate, type HeldProblem } from '@/lib/platformAdmin/view';
import { AdminForm, panelClass, type SaveBilling } from './BillingForms';
import { StoreIdentity } from './StoreIdentity';

// Payments held on orders with an open problem, for an admin to settle when the store and the shopper cannot.
export function HeldProblems({ items, save }: { items: HeldProblem[]; save: SaveBilling }) {
  return (
    <section aria-labelledby="held-problems-heading" className={panelClass}>
      <h2 id="held-problems-heading" className="text-lg font-semibold">Held payments with a problem</h2>
      <p className="mt-1 text-sm text-muted-foreground">
        {`The money stays held while the store and the shopper talk. Decide only if they cannot agree: it cannot be undone, and the service keeps ${HOLDING_FEE} either way.`}
      </p>
      <ul className="mt-2 divide-y">
        {items.map((item) => (
          <li key={item.orderId} className="grid gap-2 py-3">
            <StoreIdentity store={item.store} link={Boolean(item.store.publishedAt)} />
            <p className="text-sm font-medium">{`Order #${item.number} · ${item.total} · ${REASONS.find((r) => r.value === item.reason)?.label} · since ${formatDate(item.openedAt)}`}</p>
            <ul className="space-y-1 text-sm">
              {item.messages.map((m, i) => <li key={i} className="whitespace-pre-line break-words"><strong>{authorName(m.author, 'SHOPPER', '') === 'You' ? 'Shopper' : authorName(m.author, 'SHOPPER', '')}:</strong> {m.body}</li>)}
            </ul>
            <details className="rounded-md border p-2">
              <summary className="cursor-pointer text-sm font-medium">{`Decide order #${item.number}`}</summary>
              <div className="mt-3">
                <AdminForm title="Where should the money go?" action="decideHeldPayment" recordId={item.orderId} submit="Send the money" save={save}>
                  {[['REFUND', 'Back to the shopper'], ['RELEASE', 'To the store']].map(([value, label]) => (
                    <label key={value} className="flex min-h-11 items-center gap-2 text-sm"><input type="radio" name="decision" value={value} required />{label}</label>
                  ))}
                </AdminForm>
              </div>
            </details>
          </li>
        ))}
      </ul>
    </section>
  );
}
