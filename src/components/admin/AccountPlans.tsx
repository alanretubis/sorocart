import Link from 'next/link';
import { planIncludes, type Plan } from '@/lib/plans/catalog';
import { formatMoney } from '@/lib/platformAdmin/view';
import { panelClass } from './BillingForms';

// The plans of the 'Plans with limits' billing mode, to read only.
export function AccountPlans({ plans, inUse }: { plans: Plan[]; inUse: boolean }) {
  return (
    <section aria-labelledby="account-plans-heading" className={panelClass}>
      <h2 id="account-plans-heading" className="text-lg font-semibold">Plans with limits</h2>
      <p className="mt-1 text-sm text-muted-foreground">
        {inUse
          ? <>Plans are on. Every owner account has one of these, and they are on the public <Link href="/pricing" className="underline underline-offset-2">pricing page</Link>.</>
          : 'Plans are off, so owners do not see these and no limits apply. To turn them on, open Billing settings and choose Plans with limits.'}
      </p>
      <ul className="mt-3 grid gap-3 md:grid-cols-3">
        {plans.map((plan) => (
          <li key={plan.key} className="rounded-md border p-3">
            <p className="font-medium">{plan.name} · {formatMoney(plan.priceCents)} a month</p>
            <p className="mt-1 text-sm">{planIncludes(plan.limits).join(', ')}</p>
          </li>
        ))}
      </ul>
    </section>
  );
}
