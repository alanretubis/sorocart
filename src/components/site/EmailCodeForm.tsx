'use client';

import { useId, useState, type FormEvent, type ReactNode } from 'react';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { ownerFetch } from '@/lib/ownerFetch';

async function post(accountId: string | undefined, path: string, body: Record<string, string>): Promise<void> {
  const init = { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) };
  const response = await (accountId === undefined ? fetch(path, init) : ownerFetch(accountId, path, init));
  if (response.ok) return;
  const payload = await response.json().catch(() => ({}));
  throw new Error(typeof payload.error === 'string' ? payload.error : 'Something went wrong. Please try again.');
}

interface Props {
  // Called after the code is accepted: the caller reads the session (sign-in) or the account (link).
  onVerified: () => void | Promise<unknown>;
  // Sends the code to this address only (signing in to the same account again).
  email?: string;
  // The account an email is added to (account settings). Left out for a sign-in, which has no account yet.
  accountId?: string;
  // Sign-in by default; account settings link an email with /api/account/email/*.
  startPath?: string;
  verifyPath?: string;
  emailLabel?: string;
  codeLabel?: (email: string) => string;
  // Shown once the code is sent; a short reminder by default.
  sentNotice?: (email: string) => ReactNode;
  verifyLabel?: string;
}

const ownerCodeLabel = (email: string) => `Enter the 8-digit code we emailed to ${email}`;

// Two steps: an email address, then the 8-digit code emailed to it. Owner sign-in, adding an email to an
// account, and the platform admin sign-in all use it.
export function EmailCodeForm({
  onVerified,
  email: fixedEmail,
  accountId,
  startPath = '/api/auth/email/start',
  verifyPath = '/api/auth/email/verify',
  emailLabel = 'Email address',
  codeLabel = ownerCodeLabel,
  sentNotice = () => 'The code expires in 10 minutes.',
  verifyLabel = 'Sign in',
}: Props) {
  const id = useId();
  const [email, setEmail] = useState(fixedEmail ?? '');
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
      await post(accountId, startPath, { email: address });
      setSentTo(address);
    });
  }

  function verify(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const code = String(new FormData(event.currentTarget).get('code') ?? '').trim();
    void run(async () => {
      await post(accountId, verifyPath, { code });
      await onVerified();
    });
  }

  return (
    <div className="grid gap-3">
      {sentTo === null ? (
        <form onSubmit={sendCode} className="grid gap-3">
          {fixedEmail ? <p className="break-words text-sm">{`We'll email a code to ${fixedEmail}.`}</p> : (
            <div className="grid gap-1.5">
              <Label htmlFor={`${id}-email`}>{emailLabel}</Label>
              <Input id={`${id}-email`} type="email" autoComplete="email" required maxLength={254} value={email}
                onChange={(event) => setEmail(event.target.value)} />
            </div>
          )}
          <Button type="submit" disabled={busy} aria-busy={busy || undefined} className="justify-self-start">
            {busy ? 'Sending…' : 'Email me a code'}
          </Button>
        </form>
      ) : (
        <form onSubmit={verify} className="grid gap-3">
          <p className="text-sm" role="status">{sentNotice(sentTo)}</p>
          <div className="grid gap-1.5">
            <Label htmlFor={`${id}-code`} className="break-words leading-snug">{codeLabel(sentTo)}</Label>
            <Input id={`${id}-code`} name="code" inputMode="numeric" autoComplete="one-time-code" pattern="\d{8}" maxLength={8} required />
          </div>
          <div className="flex flex-wrap gap-2">
            <Button type="submit" disabled={busy} aria-busy={busy || undefined}>{busy ? 'Checking…' : verifyLabel}</Button>
            {!fixedEmail && <Button type="button" variant="outline" disabled={busy} onClick={() => { setSentTo(null); setError(null); }}>Use a different email</Button>}
          </div>
        </form>
      )}
      {error && <Alert variant="destructive">{error}</Alert>}
    </div>
  );
}
