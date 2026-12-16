import type { Metadata } from 'next';
import { headers } from 'next/headers';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { LegalLinks } from '@/components/site/LegalPage';
import { readBillingSettings } from '@/lib/billing/settings';
import { billingRequiredAt, nowForRequest } from '@/lib/billing/status';
import { planIncludes, TRIAL_PLAN } from '@/lib/plans/catalog';
import { readPlans } from '@/lib/plans/limits';

export const metadata: Metadata = { title: 'Pricing | SoroCart', description: 'What each SoroCart plan costs and includes.' };
// The plans, the trial and whether plans are in use at all are read from the database.
export const dynamic = 'force-dynamic';

const price = (cents: number) => `$${(cents / 100).toLocaleString('en-US', { minimumFractionDigits: cents % 100 ? 2 : 0 })}`;

// Exists only in the 'Plans with limits' billing mode, which an admin sets at /admin.
export default async function PricingPage() {
  if (!await billingRequiredAt(nowForRequest({ headers: await headers() }))) notFound();
  const [plans, { trialDays, graceDays, billingAddress }] = await Promise.all([readPlans(), readBillingSettings()]);
  const trial = plans.find((plan) => plan.key === TRIAL_PLAN);

  return (
    <div className="min-h-screen bg-white text-slate-700 dark:bg-slate-950 dark:text-slate-300">
      <header className="border-b border-slate-200 dark:border-slate-800">
        <div className="mx-auto max-w-5xl px-4 py-4 sm:px-6"><Link href="/" className="text-lg font-bold text-slate-900 dark:text-white">SoroCart</Link></div>
      </header>
      <main className="mx-auto grid max-w-5xl gap-8 px-4 py-10 sm:px-6">
        <div>
          <h1 className="text-3xl font-bold tracking-tight text-slate-900 sm:text-4xl dark:text-white">Pricing</h1>
          <p className="mt-3 text-lg">Start free, and upgrade when your shop grows. One plan covers all your stores.</p>
        </div>
        <ul className="grid gap-4 md:grid-cols-3">
          {plans.map((plan) => (
            <li key={plan.key} aria-label={plan.name} className="flex flex-col gap-4 rounded-2xl border border-slate-200 p-6 dark:border-slate-700 dark:bg-slate-900">
              <h2 className="text-xl font-semibold text-slate-900 dark:text-white">{plan.name}</h2>
              <p><span className="text-4xl font-bold text-slate-900 dark:text-white">{price(plan.priceCents)}</span> a month</p>
              <ul className="grid gap-2 border-t border-slate-200 pt-4 dark:border-slate-700">
                {planIncludes(plan.limits).map((line) => <li key={line}>{line}</li>)}
              </ul>
            </li>
          ))}
        </ul>
        <Link href="/#sign-in" className="inline-flex h-12 items-center justify-self-start rounded-full bg-blue-600 px-7 font-semibold text-white hover:bg-blue-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:ring-offset-2">Get started</Link>
        <ul className="grid gap-2 text-sm [&_li]:ml-5 [&_li]:list-disc">
          {trial && trialDays > 0 && <li>{`Try ${trial.name} free for ${trialDays} days, once per account.`}</li>}
          <li>Paid plans are paid in Testnet USDC, one month at a time. Nothing renews or is charged automatically. Testnet USDC has no real value.</li>
          <li>{`If a paid month ends without a renewal, your stores stay open for ${graceDays} more days.`}</li>
          {!billingAddress && <li>Plan payments open soon. Until then you can use Free or the trial.</li>}
        </ul>
        <LegalLinks className="border-t border-slate-200 pt-6 text-sm dark:border-slate-800" />
      </main>
    </div>
  );
}
