import { useCallback, useEffect, useRef, useState } from 'react';
import { goTo } from '@/lib/navigate';

export interface ShopperAccount { name: string | null; email: string }
export interface UseShopperResult {
  status: 'loading' | 'signedOut' | 'signedIn';
  account: ShopperAccount | null;
  emailSignInEnabled?: boolean;
  googleSignInEnabled?: boolean;
  error: string | null;
  // True from pressing Sign in until sign-in fails to start; on success the page is leaving, so it stays true.
  isSigningIn: boolean;
  // True while a sign-out request is out.
  isSigningOut: boolean;
  // Which action the current error is about, so the page can offer the right retry.
  errorAction: 'signIn' | 'signOut' | null;
  // The session ended by itself (found by recheck), rather than by signing out.
  expired: boolean;
  // Asks the server whether the session still holds, after a request was denied. 'unknown' changes nothing.
  recheck: () => Promise<'signedIn' | 'signedOut' | 'unknown'>;
  signIn: () => Promise<void>;
  signOut: () => Promise<void>;
  // The account was deleted: every part of the page shows the shopper as signed out.
  ended: () => void;
}

const FAILED_MESSAGE = "Google sign-in didn't work. Please try again.";

// The header and the page each use this hook, so a session that ends is announced to all of them.
const SESSION_ENDED = 'sorocart:shopper-session-ended';
interface SessionEnded { handle: string; expired: boolean }
const announceEnd = (detail: SessionEnded) => window.dispatchEvent(new CustomEvent<SessionEnded>(SESSION_ENDED, { detail }));

// The signed-in shopper for one store. A shopper session is separate from the owner's wallet session.
export function useShopper(handle: string): UseShopperResult {
  const [status, setStatus] = useState<UseShopperResult['status']>('loading');
  const [account, setAccount] = useState<ShopperAccount | null>(null);
  const [googleSignInEnabled, setGoogleSignInEnabled] = useState(false);
  const [emailSignInEnabled, setEmailSignInEnabled] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [isSigningIn, setIsSigningIn] = useState(false);
  const [isSigningOut, setIsSigningOut] = useState(false);
  const [errorAction, setErrorAction] = useState<'signIn' | 'signOut' | null>(null);

  const [expired, setExpired] = useState(false);
  const statusRef = useRef(status);
  const sessionVersion = useRef(0);

  useEffect(() => {
    const onEnd = (e: Event) => {
      const { detail } = e as CustomEvent<SessionEnded>;
      if (detail.handle !== handle) return;
      sessionVersion.current += 1;
      if (!detail.expired || statusRef.current !== 'signedOut') setExpired(detail.expired);
      statusRef.current = 'signedOut';
      setAccount(null);
      setStatus('signedOut');
    };
    window.addEventListener(SESSION_ENDED, onEnd);
    return () => window.removeEventListener(SESSION_ENDED, onEnd);
  }, [handle]);

  const recheck = useCallback(async () => {
    const version = sessionVersion.current;
    try {
      const res = await fetch(`/api/shopper/session?store=${encodeURIComponent(handle)}`);
      const data = await res.json();
      if (!res.ok) return 'unknown' as const;
      if (version !== sessionVersion.current) return 'signedOut' as const;
      setGoogleSignInEnabled(data?.googleSignInEnabled !== false);
      setEmailSignInEnabled(data?.emailSignInEnabled === true);
      if (data?.account) return 'signedIn' as const;
      if (data?.account !== null) return 'unknown' as const;
      announceEnd({ handle, expired: true });
      return 'signedOut' as const;
    } catch {
      return 'unknown' as const;
    }
  }, [handle]);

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
    const version = sessionVersion.current;
    (async () => {
      try {
        const res = await fetch(`/api/shopper/session?store=${encodeURIComponent(handle)}`);
        const data = await res.json();
        if (cancelled || version !== sessionVersion.current) return;
        setGoogleSignInEnabled(res.ok && data?.googleSignInEnabled !== false);
        setEmailSignInEnabled(res.ok && data?.emailSignInEnabled === true);
        const currentAccount = res.ok ? data?.account ?? null : null;
        statusRef.current = currentAccount ? 'signedIn' : 'signedOut';
        setAccount(currentAccount);
        setStatus(statusRef.current);
      } catch {
        if (cancelled || version !== sessionVersion.current) return;
        statusRef.current = 'signedOut';
        setAccount(null);
        setStatus('signedOut');
      }
    })();
    return () => { cancelled = true; };
  }, [handle]);

  const signIn = useCallback(async () => {
    setError(null);
    setErrorAction(null);
    setIsSigningIn(true);
    try {
      const res = await fetch('/api/shopper/auth/google/start', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ store: handle, returnPath: window.location.pathname }),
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
  }, [handle]);

  const signOut = useCallback(async () => {
    setError(null);
    setErrorAction(null);
    setIsSigningOut(true);
    try {
      const res = await fetch('/api/shopper/logout', { method: 'POST' });
      if (!res.ok) throw new Error('logout failed');
      announceEnd({ handle, expired: false });
    } catch {
      setError("Couldn't sign you out. Please try again.");
      setErrorAction('signOut');
    } finally {
      setIsSigningOut(false);
    }
  }, [handle]);

  const ended = useCallback(() => announceEnd({ handle, expired: false }), [handle]);

  return { ended, status, account, emailSignInEnabled, googleSignInEnabled, expired, recheck, error, errorAction, isSigningIn, isSigningOut, signIn, signOut };
}
