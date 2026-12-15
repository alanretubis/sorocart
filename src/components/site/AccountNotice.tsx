'use client';

import React, { useEffect, useState } from 'react';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { XMarkIcon } from '@heroicons/react/24/outline';
import { cn } from '@/lib/utils';

type Notice = { text: string; problem: boolean };

// The result a sign-in or account link redirect put in the URL (Google returns to /?signin=… or /?account=…).
// A signed-in owner who reads signin=failed was linking Google to the account.
export function accountNotice(params: URLSearchParams | null, signedIn: boolean): Notice | null {
  if (params?.get('signin') === 'failed') {
    return { text: signedIn ? "We couldn't connect Google. Please try again." : "We couldn't sign you in. Please try again.", problem: true };
  }
  switch (params?.get('account')) {
    case 'linked': return { text: 'Google is now connected to your account.', problem: false };
    case 'email-mismatch': return { text: 'Use the Google account for your SoroCart email.', problem: true };
    case 'email-taken': return { text: 'This email is already used by another SoroCart account.', problem: true };
    case 'changed': return { text: "You are now signed in to a different account, so Google wasn't connected.", problem: true };
    default: return null;
  }
}

// Shows that result once, then takes it out of the URL so a reload or a shared link doesn't repeat it.
export function AccountNotice({ signedIn, className }: { signedIn: boolean; className?: string }) {
  const params = useSearchParams();
  const pathname = usePathname();
  const router = useRouter();
  const [notice, setNotice] = useState(() => accountNotice(params, signedIn));

  useEffect(() => {
    if (!params || (!params.has('signin') && !params.has('account'))) return;
    const rest = new URLSearchParams(params.toString());
    rest.delete('signin');
    rest.delete('account');
    const query = rest.toString();
    router.replace(`${pathname ?? '/'}${query ? `?${query}` : ''}`, { scroll: false });
  }, [params, pathname, router]);

  if (!notice) return null;
  return (
    <div
      role={notice.problem ? 'alert' : 'status'}
      className={cn(
        'mx-auto flex max-w-4xl items-start justify-between gap-3 rounded-lg border px-4 py-3 text-sm',
        notice.problem
          ? 'border-red-200 bg-red-50 text-red-800 dark:border-red-900 dark:bg-red-950 dark:text-red-200'
          : 'border-emerald-200 bg-emerald-50 text-emerald-900 dark:border-emerald-900 dark:bg-emerald-950 dark:text-emerald-100',
        className,
      )}
    >
      <p>{notice.text}</p>
      <button type="button" onClick={() => setNotice(null)} aria-label="Dismiss"
        className="-m-1 grid size-8 shrink-0 place-items-center rounded-md hover:bg-black/5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 dark:hover:bg-white/10">
        <XMarkIcon className="h-4 w-4" aria-hidden="true" />
      </button>
    </div>
  );
}
