'use client';

import { useState } from 'react';
import { EmailCodeForm } from '@/components/site/EmailCodeForm';
import { GoogleSignInLink } from '@/components/site/SignInChoices';
import { Alert } from '@/components/ui/alert';
import { panelClass } from './BillingForms';

const sentNotice = (sentTo: string) => <>We sent an 8-digit code to <span className="break-all font-medium">{sentTo}</span>. It expires in 10 minutes.</>;

// Confirms the signed-in admin: the code goes to the account's own address only.
export function AdminCodeForm({ email, onVerified }: { email: string; onVerified: () => void }) {
  return <EmailCodeForm email={email} onVerified={onVerified} codeLabel={() => 'Sign-in code'} sentNotice={sentNotice} verifyLabel="Confirm" />;
}

// Google, or a code emailed to the admin account's address (the owner sign-in routes). The admin routes also want a
// browser confirmed by a code, so after Google on a new browser the dashboard asks for one.
export function AdminSignIn({ onSignedIn }: { onSignedIn: () => void }) {
  // Only shown once the session has been read in the browser, so there is always an address to read.
  const [googleFailed] = useState(() => typeof window !== 'undefined' && new URLSearchParams(window.location.search).get('signin') === 'failed');
  return (
    <>
      {googleFailed && <Alert variant="destructive">Google sign-in did not work. Try again, or use an emailed code.</Alert>}
      <p className="text-sm text-muted-foreground">Sign in with a platform admin account. A new browser also needs an emailed code.</p>
      <div className="max-w-md"><GoogleSignInLink href="/api/auth/google/start?purpose=admin" /></div>
      <section aria-labelledby="admin-sign-in-heading" className={`${panelClass} grid max-w-md gap-4`}>
        <h2 id="admin-sign-in-heading" className="text-lg font-semibold">Sign in by email</h2>
        <EmailCodeForm onVerified={onSignedIn} emailLabel="Admin email address" codeLabel={() => 'Sign-in code'} sentNotice={sentNotice} />
      </section>
    </>
  );
}
