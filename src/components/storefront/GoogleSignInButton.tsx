'use client';

import React from 'react';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';

// Fixed colours: a store's theme can make the page text light, but the button's own background is white.
const BUTTON_CLASS = 'border-slate-300 bg-white font-medium text-slate-900 shadow-sm hover:bg-slate-100 hover:text-slate-900 disabled:opacity-100 disabled:text-slate-700';

// The four-colour Google "G". Decorative: the button's text is its name.
function GoogleLogo() {
  return (
    <svg aria-hidden="true" focusable="false" viewBox="0 0 24 24" className="h-4 w-4 shrink-0">
      <path fill="#4285F4" d="M23.5 12.27c0-.85-.08-1.67-.22-2.45H12v4.64h6.46a5.52 5.52 0 0 1-2.4 3.62v3h3.88c2.27-2.09 3.56-5.17 3.56-8.81z" />
      <path fill="#34A853" d="M12 24c3.24 0 5.96-1.07 7.94-2.91l-3.88-3a7.2 7.2 0 0 1-10.7-3.78H1.35v3.1A12 12 0 0 0 12 24z" />
      <path fill="#FBBC05" d="M5.36 14.31a7.2 7.2 0 0 1 0-4.62v-3.1H1.35a12 12 0 0 0 0 10.82l4.01-3.1z" />
      <path fill="#EA4335" d="M12 4.77c1.76 0 3.34.61 4.58 1.8l3.44-3.44A11.5 11.5 0 0 0 12 0 12 12 0 0 0 1.35 6.59l4.01 3.1A7.15 7.15 0 0 1 12 4.77z" />
    </svg>
  );
}

function Spinner() {
  return (
    <svg aria-hidden="true" focusable="false" viewBox="0 0 24 24" className="h-4 w-4 shrink-0 animate-spin motion-reduce:animate-none" fill="none">
      <circle cx="12" cy="12" r="9" stroke="currentColor" strokeWidth="3" opacity="0.25" />
      <path d="M21 12a9 9 0 0 0-9-9" stroke="currentColor" strokeWidth="3" strokeLinecap="round" />
    </svg>
  );
}

// "Sign in with Google". While the shopper is being sent to Google it says so and cannot be pressed again.
// `compact` (the store header) says just "Sign in" below lg; the full words stay as the button's name.
export function GoogleSignInButton({ onClick, busy = false, className, compact = false }: { onClick: () => void; busy?: boolean; className?: string; compact?: boolean }) {
  return (
    <Button
      type="button"
      variant="outline"
      className={cn(BUTTON_CLASS, 'gap-2', className)}
      disabled={busy}
      aria-busy={busy || undefined}
      onClick={onClick}
    >
      {busy ? <Spinner /> : <GoogleLogo />}
      {!compact ? (busy ? 'Redirecting to Google…' : 'Sign in with Google')
        : busy ? <span className="sr-only lg:not-sr-only">Redirecting to Google…</span>
        : <span>Sign in<span className="sr-only lg:not-sr-only"> with Google</span></span>}
    </Button>
  );
}
