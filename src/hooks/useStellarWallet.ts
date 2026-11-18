import { useEffect, useRef, useState } from 'react';
import { WALLET_NOT_FOUND } from '@/lib/stellar/varial';
import { isConnected, requestAccess, signMessage } from '@stellar/freighter-api';
import { useAuthStore } from '@/store/authStore';
import { walletSignature } from '@/lib/walletSignature';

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

  const connectFreighter = async () => {
    if (busy.current) return null;
    busy.current = true;
    generation.current += 1;
    setIsLoading(true);
    setError(null);
    try {
      const connection = await isConnected();
      if (connection.error) throw new Error(connection.error.message);
      if (!connection.isConnected) throw new Error(WALLET_NOT_FOUND);
      const access = await requestAccess();
      if (access.error) throw new Error(access.error.message);
      const prior = useAuthStore.getState().publicKey;
      if (prior && prior !== access.address) {
        await authRequest('logout', {});
        disconnect();
      }
      const challenge = await authRequest('challenge', { publicKey: access.address });
      if (!challenge.id || !challenge.message) throw new Error('Invalid wallet challenge.');
      const signed = await signMessage(challenge.message, { address: access.address, networkPassphrase: 'Test SDF Network ; September 2015' });
      if (signed.error) throw new Error(signed.error.message);
      if (!signed.signedMessage || signed.signerAddress !== access.address) throw new Error('The wallet signed with a different account.');
      const session = await authRequest('verify', { id: challenge.id, signature: walletSignature(signed.signedMessage) });
      if (session.publicKey !== access.address) throw new Error('Wallet verification returned a different account.');
      setPublicKey(session.publicKey);
      setNeedsVerification(false);
      return session.publicKey;
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Varial verification failed.');
      return null;
    } finally {
      setSessionReady(true);
      setIsLoading(false);
      busy.current = false;
    }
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

  return { connectFreighter, handleDisconnect, isLoading, error, sessionReady, needsVerification };
}
