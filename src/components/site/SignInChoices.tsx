'use client';

import React from 'react';
import { WalletIcon } from '@heroicons/react/24/outline';

import { Button, buttonVariants } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import type { WalletState } from '@/components/site/WalletButton';
import { WalletChooser } from '@/components/site/WalletChooser';
import { EmailCodeForm } from '@/components/site/EmailCodeForm';
import { emailSignInOffered } from '@/lib/emailSignIn';

export const GOOGLE_SIGN_IN_PATH = '/api/auth/google/start?purpose=sign-in';

function GoogleMark() {
  return (
    <svg viewBox="0 0 24 24" className="h-5 w-5 shrink-0" aria-hidden="true" focusable="false">
      <path fill="#4285F4" d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92a5.06 5.06 0 0 1-2.2 3.32v2.77h3.57c2.08-1.92 3.27-4.74 3.27-8.1z" />
      <path fill="#34A853" d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84A11 11 0 0 0 12 23z" />
      <path fill="#FBBC05" d="M5.84 14.1A6.6 6.6 0 0 1 5.5 12c0-.73.13-1.44.34-2.1V7.06H2.18A11 11 0 0 0 1 12c0 1.78.43 3.46 1.18 4.94l3.66-2.84z" />
      <path fill="#EA4335" d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15A10.96 10.96 0 0 0 12 1 11 11 0 0 0 2.18 7.06l3.66 2.84C6.71 7.31 9.14 5.38 12 5.38z" />
    </svg>
  );
}

// `href` is the owner sign-in by default; /admin passes its own, which returns there.
export function GoogleSignInLink({ href = GOOGLE_SIGN_IN_PATH }: { href?: string }) {
  return (
    <a href={href} className={cn(buttonVariants({ variant: 'outline' }), 'h-11 w-full gap-2 bg-white text-base font-semibold dark:bg-slate-900')}>
      <GoogleMark />
      Continue with Google
    </a>
  );
}

function Divider() {
  return (
    <div className="flex items-center gap-3 text-xs font-medium uppercase tracking-wide text-slate-600 dark:text-slate-400" aria-hidden="true">
      <span className="h-px flex-1 bg-slate-200 dark:bg-slate-700" />or<span className="h-px flex-1 bg-slate-200 dark:bg-slate-700" />
    </div>
  );
}

interface Props {
  wallet: WalletState;
  // After an emailed code is accepted: the page reads the new session.
  onSignedIn: () => void | Promise<unknown>;
  id?: string;
  className?: string;
}

// The ways an owner signs in or signs up: Google, a code emailed to them (when offered), or a Stellar wallet.
export function SignInChoices({ wallet, onSignedIn, id, className }: Props) {
  const { isLoading, error, onConnect, choices } = wallet;
  return (
    <div id={id} data-cta className={cn('grid w-full max-w-sm gap-4 text-left', className)}>
      <GoogleSignInLink />
      {emailSignInOffered() && (
        <>
          <Divider />
          <EmailCodeForm onVerified={onSignedIn} />
        </>
      )}
      <Divider />
      <WalletChooser wallets={choices} purpose="connect">
        <Button
          type="button"
          variant="outline"
          onClick={(choices?.length ?? 0) > 1 ? undefined : onConnect}
          disabled={isLoading}
          aria-busy={isLoading}
          className="h-11 w-full gap-2 bg-white text-base font-semibold dark:bg-slate-900"
        >
          <WalletIcon className="h-5 w-5" aria-hidden="true" />
          {isLoading ? 'Connecting...' : 'Connect a wallet'}
        </Button>
      </WalletChooser>
      {error && (
        <p role="alert"
          className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700 dark:border-red-900 dark:bg-red-950 dark:text-red-300">
          {error}
        </p>
      )}
    </div>
  );
}
