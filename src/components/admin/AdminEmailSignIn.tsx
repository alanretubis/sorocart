'use client';

import { EmailCodeForm } from '@/components/site/EmailCodeForm';
import { panelClass } from './BillingForms';

// Platform admins sign in only with a code emailed to the admin account's address: the email routes are the
// owner ones, and the admin routes refuse a Google or wallet session on the same account.
export function AdminEmailSignIn({ onSignedIn }: { onSignedIn: () => void }) {
  return (
    <section aria-labelledby="admin-sign-in-heading" className={`${panelClass} grid max-w-md gap-4`}>
      <h2 id="admin-sign-in-heading" className="text-lg font-semibold">Sign in by email</h2>
      <EmailCodeForm
        onVerified={onSignedIn}
        emailLabel="Admin email address"
        codeLabel={() => 'Sign-in code'}
        sentNotice={(sentTo) => <>We sent an 8-digit code to <span className="break-all font-medium">{sentTo}</span>. It expires in 10 minutes.</>}
      />
    </section>
  );
}
