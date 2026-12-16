import { useCallback, useEffect, useRef, useState } from 'react';
import { toOwnerAccount, useAuthStore, type OwnerAccount } from '@/store/authStore';
import { walletSignature } from '@/lib/walletSignature';
import { availableWallets, connectWallet, TESTNET_PASSPHRASE, type StellarWallet } from '@/lib/stellar/wallets';
import { useAvailableWallets } from '@/hooks/useAvailableWallets';
import { ownerFetch } from '@/lib/ownerFetch';

const WALLET_PREFERENCE = 'sorocart-owner-wallet';

export const EXPIRED_WALLET = 'Your session expired. Verify your wallet, then retry saving. Your edits are still on screen.';
export const EXPIRED_ACCOUNT = 'Your session expired. Choose Sign in again in the account menu, then retry saving. Your edits are still on screen.';

type AuthReply = { publicKey?: string | null; account?: unknown; id?: string; message?: string; wallet?: string };

// `accountId` is given for a change to that signed-in account; signing in and out has no account to name.
async function authRequest(path: string, data?: unknown, accountId?: string): Promise<AuthReply> {
  const url = `/api/${path}`;
  const init = {
    method: data === undefined ? 'GET' : 'POST', cache: 'no-store' as const,
    ...(data === undefined ? {} : { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data) }),
  };
  const response = await (accountId === undefined ? fetch(url, init) : ownerFetch(accountId, url, init));
  const body = await response.json();
  if (!response.ok) throw new Error(typeof body.error === 'string' ? body.error : 'Wallet verification failed.');
  return body as AuthReply;
}

const readSession = async (): Promise<OwnerAccount | null> => toOwnerAccount((await authRequest('auth/session')).account);

function rememberWallet(wallet: StellarWallet) {
  try { localStorage.setItem(WALLET_PREFERENCE, wallet); } catch { /* The session still works without storage. */ }
}

// Proves `wallet` belongs to the owner and links it to the account `accountId` (the session is kept; it is refused
// if the session is another account's by then). Resolves to
// the linked address; rejects with the server's copy (for example a wallet linked to another account).
export async function linkWalletToAccount(accountId: string, wallet: StellarWallet): Promise<string> {
  const { address, signMessage } = await connectWallet(wallet, TESTNET_PASSPHRASE, 'verify');
  const challenge = await authRequest('account/wallet/challenge', { publicKey: address }, accountId);
  if (!challenge.id || !challenge.message) throw new Error('Invalid wallet challenge.');
  const linked = await authRequest('account/wallet/verify', { id: challenge.id, signature: walletSignature(await signMessage(challenge.message)) }, accountId);
  if (linked.wallet !== address) throw new Error('Wallet verification returned a different account.');
  rememberWallet(wallet);
  return address;
}

// Link mode: connects a wallet to the account `accountId` (the publish step and account settings). The account in
// the auth store gets the wallet; nothing else about the session changes.
export function useWalletLink(accountId: string) {
  const wallets = useAvailableWallets();
  const setWallet = useAuthStore((state) => state.setWallet);
  const [isLinking, setIsLinking] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const busy = useRef(false);

  const link = useCallback(async (wallet: StellarWallet = 'Varial'): Promise<string | null> => {
    if (busy.current) return null;
    busy.current = true;
    setIsLinking(true);
    setError(null);
    try {
      const address = await linkWalletToAccount(accountId, wallet);
      if (useAuthStore.getState().account?.id === accountId) setWallet(address);
      return address;
    } catch (err) {
      setError(err instanceof Error ? err.message : `${wallet} verification failed.`);
      return null;
    } finally {
      busy.current = false;
      setIsLinking(false);
    }
  }, [accountId, setWallet]);

  return { link, wallets, isLinking, error, clearError: () => setError(null) };
}

// Sign-in mode: the owner session (read from the server), wallet sign-in, and sign-out.
export function useStellarWallet(ready = true) {
  const [isLoading, setIsLoading] = useState(false);
  const [sessionReady, setSessionReady] = useState(false);
  const [needsVerification, setNeedsVerification] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const wallets = useAvailableWallets();
  const { setAccount, disconnect } = useAuthStore();
  const busy = useRef(false);
  const generation = useRef(0);

  useEffect(() => {
    if (!ready) return;
    let active = true;
    const started = generation.current;
    void readSession().then((account) => {
      if (!active || started !== generation.current) return;
      // The server session, never the remembered localStorage account, is authoritative.
      setAccount(account);
      setSessionReady(true);
    }).catch(() => {
      if (!active || started !== generation.current) return;
      disconnect();
      setError('Could not check your session. Sign in to try again.');
      setSessionReady(true);
    });
    return () => { active = false; };
  }, [ready, setAccount, disconnect]);

  useEffect(() => {
    const expired = () => {
      setNeedsVerification(true);
      // By how the owner signed in: a linked wallet may not be on this device.
      setError(useAuthStore.getState().account?.method === 'WALLET' ? EXPIRED_WALLET : EXPIRED_ACCOUNT);
    };
    window.addEventListener('sorocart-session-expired', expired);
    return () => window.removeEventListener('sorocart-session-expired', expired);
  }, []);

  // Re-reads the session after a sign-in or a change to the account made elsewhere (emailed code, account
  // settings). Resolves to the account, or null when signed out, the read failed, or a later sign-in or sign-out
  // replaced it.
  const refreshSession = useCallback(async (): Promise<OwnerAccount | null> => {
    const started = ++generation.current;
    try {
      const account = await readSession();
      if (started !== generation.current) return null;
      setAccount(account);
      if (account) { setNeedsVerification(false); setError(null); }
      return account;
    } catch {
      if (started === generation.current) setError('Could not check your session. Please try again.');
      return null;
    } finally {
      setSessionReady(true);
    }
  }, [setAccount]);

  const connect = async (wallet: StellarWallet) => {
    if (busy.current) return null;
    busy.current = true;
    generation.current += 1;
    setIsLoading(true);
    setError(null);
    try {
      const { address, signMessage } = await connectWallet(wallet, TESTNET_PASSPHRASE, 'verify');
      // Signing in with another wallet is signing in to another account: end this one first.
      const prior = useAuthStore.getState().account;
      if (prior && prior.wallet !== address) {
        await authRequest('auth/logout', {});
        disconnect();
      }
      const challenge = await authRequest('auth/challenge', { publicKey: address });
      if (!challenge.id || !challenge.message) throw new Error('Invalid wallet challenge.');
      const session = await authRequest('auth/verify', { id: challenge.id, signature: walletSignature(await signMessage(challenge.message)) });
      if (session.publicKey !== address) throw new Error('Wallet verification returned a different account.');
      const account = await readSession();
      if (!account || account.wallet !== address) throw new Error('Wallet verification returned a different account.');
      setAccount(account);
      setNeedsVerification(false);
      rememberWallet(wallet);
      return address;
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
      await authRequest('auth/logout', {});
      disconnect();
      setNeedsVerification(false);
    } catch {
      setError('Could not sign out securely. Please try again.');
    } finally { busy.current = false; setIsLoading(false); }
  };

  return {
    connectFreighter: () => connect('Varial'), connectWallet: connect, wallets,
    verifyWallet, handleDisconnect, refreshSession, isLoading, error, sessionReady, needsVerification,
  };
}
