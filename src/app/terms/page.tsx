import type { Metadata } from 'next';
import { ContactSection, LegalPage, LegalSection } from '@/components/site/LegalPage';
import { formatStorage } from '@/lib/plans/catalog';
import { HOLDING_FEE, RELEASE_AFTER_DAYS } from '@/lib/escrow/view';
import { readPlans } from '@/lib/plans/limits';
import { readBillingSettings } from '@/lib/billing/settings';

export const metadata: Metadata = { title: 'Terms | SoroCart', description: 'The rules for using SoroCart, and what each plan includes.' };
// The plans and periods are the ones the app applies, read from the database.
export const dynamic = 'force-dynamic';

const count = (n: number) => n.toLocaleString('en-US');

export default async function TermsPage() {
  const [plans, { trialDays, graceDays }] = await Promise.all([readPlans(), readBillingSettings()]);
  return (
    <LegalPage title="Terms" updated="17 December 2026">
      <p>By using SoroCart you agree to these terms.</p>

      <LegalSection title="Testnet only">
        <p>SoroCart runs on the Stellar Testnet. Testnet XLM and USDC have no real value, and the network can be reset at any time. Do not send real funds or use SoroCart to sell for real money.</p>
      </LegalSection>

      <LegalSection title="Plans">
        <p>When plans are in use, each owner account has one plan, which covers all of its stores.</p>
        <div className="overflow-x-auto" role="region" aria-label="Plans" tabIndex={0}>
          <table className="w-full min-w-[32rem] text-left text-sm">
            <thead><tr className="border-b border-slate-300 dark:border-slate-700">
              {['Plan', 'Price per month', 'Stores', 'Products', 'Orders per month', 'File storage'].map((h) => <th key={h} scope="col" className="py-2 pr-4 font-semibold">{h}</th>)}
            </tr></thead>
            <tbody>
              {plans.map((plan) => (
                <tr key={plan.key} className="border-b border-slate-200 dark:border-slate-800">
                  <th scope="row" className="py-2 pr-4 font-semibold">{plan.name}</th>
                  <td className="py-2 pr-4">{`$${count(plan.priceCents / 100)}`}</td>
                  <td className="py-2 pr-4">{count(plan.limits.stores)}</td>
                  <td className="py-2 pr-4">{count(plan.limits.products)}</td>
                  <td className="py-2 pr-4">{count(plan.limits.ordersPerMonth)}</td>
                  <td className="py-2 pr-4">{formatStorage(plan.limits.storageMb)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <ul>
          <li>Paid plans are paid in Testnet USDC, one month at a time. Nothing renews or is charged automatically.</li>
          {trialDays > 0 && <li>{`An account that has never paid can try Standard once, for ${trialDays} days.`}</li>}
          <li>{`If a paid month ends without a renewal, your stores stay open for ${graceDays} more days. After that they are unavailable to shoppers until you renew or move to a plan your account fits.`}</li>
        </ul>
      </LegalSection>

      <LegalSection title="Your stores">
        <ul>
          <li>You are responsible for what you publish and sell, for fulfilling orders, and for refunds. Unless you choose to hold payments, they go straight from the shopper&apos;s wallet to yours, and SoroCart cannot reverse them.</li>
          <li>Use shoppers&apos; details only to handle their orders and the messages they asked for.</li>
          <li>Do not publish anything illegal, deceptive or harmful, or try to disrupt the service.</li>
        </ul>
      </LegalSection>

      <LegalSection title="Payments held until delivery">
        <p>A store can choose to have USDC payments held until the shopper accepts delivery. The order page says so before you pay.</p>
        <ul>
          <li>The money waits in a contract on the Stellar Testnet, run with Trustless Work. The store is paid when the shopper accepts delivery, or {RELEASE_AFTER_DAYS} days after it marks the order fulfilled if the shopper does not answer and has no open problem.</li>
          <li>The shopper is refunded if the store cancels the order. If the two cannot agree on a problem, SoroCart decides who receives the money. It can only go to the shopper or the store.</li>
          <li>Trustless Work keeps {HOLDING_FEE} of each payment or refund.</li>
        </ul>
      </LegalSection>

      <LegalSection title="Wallets created for you">
        <p>If you ask us to create a wallet for your account, our provider Fystack keeps its key and sends money from it when you ask in Account settings. You depend on SoroCart and Fystack to reach it, so withdraw to a wallet of your own whenever you like.</p>
      </LegalSection>

      <LegalSection title="Cashing out to a bank">
        <p>Cashing out is a test feature run with Gaian. You pay USDC on the Stellar Testnet and the bank payment is simulated, so no bank account receives money. A payment you approve cannot be undone.</p>
      </LegalSection>

      <LegalSection title="Suspension and ending your account">
        <p>We can suspend an account that breaks these terms. Its stores are unavailable while it is suspended. You can delete your account at any time from Account settings, once open orders are finished.</p>
      </LegalSection>

      <LegalSection title="No warranty">
        <p>SoroCart is provided as it is, without a promise that it will always be available or free of errors.</p>
      </LegalSection>
      <ContactSection />
    </LegalPage>
  );
}
