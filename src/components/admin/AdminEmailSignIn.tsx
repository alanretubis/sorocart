'use client';

import { useState, type FormEvent } from 'react';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { panelClass } from './BillingForms';

async function post(path: string, body: Record<string, string>): Promise<void> {
  const response = await fetch(path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  if (response.ok) return;
  const payload = await response.json().catch(() => ({}));
  throw new Error(typeof payload.error === 'string' ? payload.error : 'Something went wrong. Please try again.');
}

// Platform admins sign in only with a code emailed to the admin account's address: the email routes are the
// owner ones, and the admin routes refuse a Google or wallet session on the same account.
export function AdminEmailSignIn({ onSignedIn }: { onSignedIn: () => void }) {
  const [email, setEmail] = useState('');
  const [sentTo, setSentTo] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function run(work: () => Promise<void>) {
    setBusy(true);
    setError(null);
    try {
      await work();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Something went wrong. Please try again.');
    } finally {
      setBusy(false);
    }
  }

  function sendCode(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const address = email.trim();
    void run(async () => {
      await post('/api/auth/email/start', { email: address });
      setSentTo(address);
    });
  }

  function verify(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const code = String(new FormData(event.currentTarget).get('code') ?? '').trim();
    void run(async () => {
      await post('/api/auth/email/verify', { code });
      onSignedIn();
    });
  }

  return (
    <section aria-labelledby="admin-sign-in-heading" className={`${panelClass} grid max-w-md gap-4`}>
      <h2 id="admin-sign-in-heading" className="text-lg font-semibold">Sign in by email</h2>
      {sentTo === null ? (
        <form onSubmit={sendCode} className="grid gap-3">
          <div className="grid gap-1.5">
            <Label htmlFor="admin-email">Admin email address</Label>
            <Input id="admin-email" type="email" autoComplete="email" required maxLength={254} value={email}
              onChange={(event) => setEmail(event.target.value)} />
          </div>
          <Button type="submit" disabled={busy} aria-busy={busy || undefined} className="justify-self-start">
            {busy ? 'Sending…' : 'Email me a code'}
          </Button>
        </form>
      ) : (
        <form onSubmit={verify} className="grid gap-3">
          <p className="text-sm" role="status">We sent an 8-digit code to <span className="break-all font-medium">{sentTo}</span>. It expires in 10 minutes.</p>
          <div className="grid gap-1.5">
            <Label htmlFor="admin-code">Sign-in code</Label>
            <Input id="admin-code" name="code" inputMode="numeric" autoComplete="one-time-code" pattern="\d{8}" maxLength={8} required />
          </div>
          <div className="flex flex-wrap gap-2">
            <Button type="submit" disabled={busy} aria-busy={busy || undefined}>{busy ? 'Signing in…' : 'Sign in'}</Button>
            <Button type="button" variant="outline" disabled={busy} onClick={() => { setSentTo(null); setError(null); }}>Use a different email</Button>
          </div>
        </form>
      )}
      {error && <Alert variant="destructive">{error}</Alert>}
    </section>
  );
}
