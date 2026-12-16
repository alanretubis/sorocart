'use client';

import React, { useEffect, useRef, useState } from 'react';
import { Alert } from '@/components/ui/alert';
import { Button, type ButtonProps } from '@/components/ui/button';
import { ownerFetch } from '@/lib/ownerFetch';
import { useAuthStore } from '@/store/authStore';

const PATH = '/api/account/managed-wallet';
const FAILED = 'We could not set up your wallet. Try again in a minute.';

interface Props extends Pick<ButtonProps, 'variant' | 'size'> { accountId: string; onCreated?: (wallet: string) => void }

// For an owner without a Stellar wallet: makes one whose key the wallet provider keeps. Shows nothing where the
// deployment has no provider.
export function ManagedWalletButton({ accountId, onCreated, variant = 'outline', size }: Props) {
  const [offered, setOffered] = useState(false);
  const [isCreating, setIsCreating] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const busy = useRef(false);

  useEffect(() => {
    let shown = true;
    ownerFetch(accountId, PATH, { cache: 'no-store' })
      .then(async (response) => { if (response.ok && shown) setOffered(((await response.json()) as { offered?: unknown }).offered === true); })
      .catch(() => { /* Connecting a wallet still works. */ });
    return () => { shown = false; };
  }, [accountId]);

  const create = async () => {
    if (busy.current) return;
    busy.current = true;
    setIsCreating(true);
    setError(null);
    try {
      const response = await ownerFetch(accountId, PATH, { method: 'POST' });
      const body = (await response.json()) as { wallet?: unknown; error?: unknown };
      if (!response.ok || typeof body.wallet !== 'string') throw new Error(typeof body.error === 'string' ? body.error : FAILED);
      const { account, setWallet } = useAuthStore.getState();
      if (account?.id === accountId) setWallet(body.wallet);
      onCreated?.(body.wallet);
    } catch (err) {
      // A lost connection's own message means nothing to an owner.
      setError(err instanceof Error && !(err instanceof TypeError) && !(err instanceof SyntaxError) ? err.message : FAILED);
    } finally {
      busy.current = false;
      setIsCreating(false);
    }
  };

  if (!offered) return null;
  return (
    <div className="grid gap-2">
      <p className="text-xs text-slate-600 dark:text-slate-400">No wallet? We can create one for your account. SoroCart&apos;s wallet provider keeps its key, so there is nothing to install or write down. It cannot be changed later.</p>
      <Button type="button" variant={variant} size={size} className="justify-self-start" disabled={isCreating} aria-busy={isCreating || undefined} onClick={() => { void create(); }}>
        {isCreating ? 'Creating your wallet...' : 'Create a wallet for me'}
      </Button>
      {isCreating && <p role="status" className="text-xs text-slate-600 dark:text-slate-400">This can take up to a minute.</p>}
      {error && <Alert variant="destructive">{error}</Alert>}
    </div>
  );
}
