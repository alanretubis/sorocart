import { useEffect, useRef, useState } from 'react';
import { useAuthStore } from '@/store/authStore';
import { walletSignature } from '@/lib/walletSignature';
import { availableWallets, connectWallet, TESTNET_PASSPHRASE, type StellarWallet } from '@/lib/stellar/wallets';
import { useAvailableWallets } from '@/hooks/useAvailableWallets';

const WALLET_PREFERENCE = 'sorocart-owner-wallet';

async function authRequest(path: string, data?: unknown) {
  const response = await fetch(`/api/auth/${path}`, {
    method: data === undefined ? 'GET' : 'POST', cache: 'no-store',
    ...(data === undefined ? {} : { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data) }),
  });
  const body = await response.json();
  if (!response.ok) throw new Error(typeof body.error === 'string' ? body.error : 'Wallet verification failed.');
  return body as { publicKey?: string | null; id?: string; message?: string };
}

export function useStellarWallet(ready = true) {
  const [isLoading, setIsLoading] = useState(false);
  const [sessionReady, setSessionReady] = useState(false);
  const [needsVerification, setNeedsVerification] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const wallets = useAvailableWallets();
  const { setPublicKey, disconnect } = useAuthStore();
  const busy = useRef(false);
  const generation = useRef(0);

  useEffect(() => {
    if (!ready) return;
    let active = true;
    const started = generation.current;
    void authRequest('session').then((session) => {
      if (!active || started !== generation.current) return;
      // The server session, never the remembered localStorage address, is authoritative.
      setPublicKey(session.publicKey ?? null);
      setSessionReady(true);
    }).catch(() => {
      if (!active || started !== generation.current) return;
      disconnect();
      setError('Could not check your wallet session. Connect to try again.');
      setSessionReady(true);
    });
    return () => { active = false; };
  }, [ready, setPublicKey, disconnect]);

  useEffect(() => {
    const expired = () => {
      setNeedsVerification(true);
      setError('Your session expired. Verify your wallet, then retry saving. Your edits are still on screen.');
    };
    window.addEventListener('sorocart-session-expired', expired);
    return () => window.removeEventListener('sorocart-session-expired', expired);
  }, []);

  const connect = async (wallet: StellarWallet) => {
    if (busy.current) return null;
    busy.current = true;
    generation.current += 1;
    setIsLoading(true);
    setError(null);
    try {
      const { address, signMessage } = await connectWallet(wallet, TESTNET_PASSPHRASE, 'verify');
      const prior = useAuthStore.getState().publicKey;
      if (prior && prior !== address) {
        await authRequest('logout', {});
        disconnect();
      }
      const challenge = await authRequest('challenge', { publicKey: address });
      if (!challenge.id || !challenge.message) throw new Error('Invalid wallet challenge.');
      const session = await authRequest('verify', { id: challenge.id, signature: walletSignature(await signMessage(challenge.message)) });
      if (session.publicKey !== address) throw new Error('Wallet verification returned a different account.');
      setPublicKey(session.publicKey);
      setNeedsVerification(false);
      try { localStorage.setItem(WALLET_PREFERENCE, wallet); } catch { /* The session still works without storage. */ }
      return session.publicKey;
    } catch (err) {
      setError(err instanceof Error ? err.message : `${wallet} verification failed.`);
      return null;
    } finally {
      setSessionReady(true);
      setIsLoading(false);
      busy.current = false;
    }
  };

  const verifyWallet = () => {
    let wallet: StellarWallet = 'Varial';
    try {
      const preferred = availableWallets().find((name) => name === localStorage.getItem(WALLET_PREFERENCE));
      if (preferred) wallet = preferred;
    } catch { /* Use Varial when the preference is unavailable. */ }
    return connect(wallet);
  };

  const handleDisconnect = async () => {
    if (busy.current) return;
    busy.current = true;
    generation.current += 1;
    setIsLoading(true);
    setError(null);
    try {
      await authRequest('logout', {});
      disconnect();
      setNeedsVerification(false);
    } catch {
      setError('Could not disconnect securely. Please try again.');
    } finally { busy.current = false; setIsLoading(false); }
  };

  return {
    connectFreighter: () => connect('Varial'), connectWallet: connect, wallets,
    verifyWallet, handleDisconnect, isLoading, error, sessionReady, needsVerification,
  };
}
