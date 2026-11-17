import { useCallback, useEffect, useState } from 'react';
import { goTo } from '@/lib/navigate';

export interface ShopperAccount { name: string | null; email: string }
export interface UseShopperResult {
  status: 'loading' | 'signedOut' | 'signedIn';
  account: ShopperAccount | null;
  error: string | null;
  // True from pressing Sign in until sign-in fails to start; on success the page is leaving, so it stays true.
  isSigningIn: boolean;
  // True while a sign-out request is out.
  isSigningOut: boolean;
  // Which action the current error is about, so the page can offer the right retry.
  errorAction: 'signIn' | 'signOut' | null;
  signIn: () => Promise<void>;
  signOut: () => Promise<void>;
}

const FAILED_MESSAGE = "Google sign-in didn't work. Please try again.";

// The signed-in shopper for one store. A shopper session is separate from the owner's wallet session.
export function useShopper(publicKey: string): UseShopperResult {
  const [status, setStatus] = useState<UseShopperResult['status']>('loading');
  const [account, setAccount] = useState<ShopperAccount | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [isSigningIn, setIsSigningIn] = useState(false);
  const [isSigningOut, setIsSigningOut] = useState(false);
  const [errorAction, setErrorAction] = useState<'signIn' | 'signOut' | null>(null);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    if (params.get('signin') === 'failed') {
      setError(FAILED_MESSAGE);
      setErrorAction('signIn');
      params.delete('signin');
      const query = params.toString();
      window.history.replaceState(null, '', `${window.location.pathname}${query ? `?${query}` : ''}${window.location.hash}`);
    }
    let cancelled = false;
    (async () => {
      try {
        const res = await fetch(`/api/shopper/session?store=${encodeURIComponent(publicKey)}`);
        const data = await res.json();
        if (cancelled) return;
        setAccount(data?.account ?? null);
        setStatus(data?.account ? 'signedIn' : 'signedOut');
      } catch {
        if (!cancelled) { setAccount(null); setStatus('signedOut'); }
      }
    })();
    return () => { cancelled = true; };
  }, [publicKey]);

  const signIn = useCallback(async () => {
    setError(null);
    setErrorAction(null);
    setIsSigningIn(true);
    try {
      const res = await fetch('/api/shopper/auth/google/start', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ store: publicKey, returnPath: window.location.pathname }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || typeof data.authorizeUrl !== 'string') {
        setError(typeof data.error === 'string' ? data.error : FAILED_MESSAGE);
        setErrorAction('signIn');
        setIsSigningIn(false);
        return;
      }
      // Stays busy: the browser is leaving for Google.
      goTo(data.authorizeUrl);
    } catch {
      setError(FAILED_MESSAGE);
      setErrorAction('signIn');
      setIsSigningIn(false);
    }
  }, [publicKey]);

  const signOut = useCallback(async () => {
    setError(null);
    setErrorAction(null);
    setIsSigningOut(true);
    try {
      const res = await fetch('/api/shopper/logout', { method: 'POST' });
      if (!res.ok) throw new Error('logout failed');
      setAccount(null);
      setStatus('signedOut');
    } catch {
      setError("Couldn't sign you out. Please try again.");
      setErrorAction('signOut');
    } finally {
      setIsSigningOut(false);
    }
  }, []);

  return { status, account, error, errorAction, isSigningIn, isSigningOut, signIn, signOut };
}
