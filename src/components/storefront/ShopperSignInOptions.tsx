'use client';

import { useEffect, useId, useRef, useState, type FormEvent } from 'react';
import { Mail } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { LegalLinks } from '@/components/site/LegalPage';
import { cn } from '@/lib/utils';
import { GoogleSignInButton } from './GoogleSignInButton';

interface Props {
  handle: string;
  emailEnabled?: boolean;
  googleEnabled?: boolean;
  busy?: boolean;
  compact?: boolean;
  className?: string;
  onGoogleSignIn: () => void;
}

const failure = 'Sign-in is temporarily unavailable. Please try again.';

export function ShopperSignInOptions({ handle, emailEnabled, googleEnabled = true, busy, compact, className, onGoogleSignIn }: Props) {
  const [open, setOpen] = useState(false);
  const [step, setStep] = useState<'email' | 'code'>('email');
  const [email, setEmail] = useState('');
  const [code, setCode] = useState('');
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const id = useId();
  const field = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (open) field.current?.focus();
  }, [open, step]);

  if (!emailEnabled && !googleEnabled) return compact ? null : <p className={className}>Sign-in is unavailable for this store.</p>;
  if (!emailEnabled) return <GoogleSignInButton busy={busy} compact={compact} className={className} onClick={onGoogleSignIn} />;

  const changeOpen = (next: boolean) => {
    setOpen(next);
    if (next) {
      setStep('email');
      setEmail('');
      setCode('');
      setError(null);
    }
  };

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (pending) return;
    const starting = step === 'email';
    setPending(true);
    setError(null);
    try {
      const response = await fetch(`/api/shopper/auth/email/${starting ? 'start' : 'verify'}`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(starting ? { store: handle, email } : { store: handle, code }),
      });
      if (!response.ok) {
        const data = await response.json().catch(() => null);
        setError(typeof data?.error === 'string' && response.status < 500 ? data.error : failure);
        return;
      }
      if (starting) {
        setCode('');
        setStep('code');
      } else {
        window.location.reload();
      }
    } catch {
      setError(failure);
    } finally {
      setPending(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={(next) => { if (!pending) changeOpen(next); }}>
      <div className={cn('flex items-center gap-2', compact ? 'shrink-0' : cn('flex-wrap', className))}>
        {googleEnabled && <GoogleSignInButton busy={busy} compact={compact} onClick={onGoogleSignIn} className={compact ? 'h-12 px-2.5 max-[359px]:[&>span]:sr-only md:h-9 lg:px-3' : undefined} />}
        <DialogTrigger asChild>
          <Button type="button" variant="outline" className={cn('border-slate-300 bg-white text-slate-900 hover:bg-slate-100 hover:text-slate-900', compact && 'h-12 min-w-12 px-2.5 md:h-9 md:min-w-9')}>
            <Mail aria-hidden="true" />
            <span className={compact ? 'sr-only lg:not-sr-only' : undefined}>Continue with email</span>
          </Button>
        </DialogTrigger>
      </div>
      <DialogContent className="w-[calc(100vw-2rem)] max-w-sm">
        <DialogHeader>
          <DialogTitle>{step === 'code' ? 'Enter your email code' : 'Sign in or create an account'}</DialogTitle>
          <DialogDescription className="break-words">
            {step === 'code' ? `We sent an 8-digit code to ${email.trim()}.` : 'Sign in to check out and track orders from this store.'}
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={submit} className="grid gap-3">
          {step === 'email' ? (
            <div className="grid gap-2">
              <Label htmlFor={`${id}-email`}>Email address</Label>
              <Input ref={field} id={`${id}-email`} type="email" autoComplete="email" maxLength={254} required value={email} onChange={(event) => setEmail(event.target.value)} />
            </div>
          ) : (
            <div className="grid gap-2">
              <Label htmlFor={`${id}-code`}>8-digit code</Label>
              <Input key="code" ref={field} id={`${id}-code`} inputMode="numeric" autoComplete="one-time-code" value={code} onChange={(event) => setCode(event.target.value.replace(/\D/g, '').slice(0, 8))} pattern="[0-9]{8}" required />
            </div>
          )}
          {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
          <Button type="submit" disabled={pending} aria-busy={pending}>
            {step === 'email' ? (pending ? 'Sending…' : 'Send code') : (pending ? 'Verifying…' : 'Verify and sign in')}
          </Button>
          {step === 'code' && <Button type="button" variant="ghost" disabled={pending} onClick={() => { setError(null); setStep('email'); }}>Change email or resend code</Button>}
        </form>
        <LegalLinks className="text-xs text-muted-foreground" />
      </DialogContent>
    </Dialog>
  );
}
