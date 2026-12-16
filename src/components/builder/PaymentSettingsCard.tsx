'use client';

import React, { useState } from 'react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import type { PaymentSettings } from '@/hooks/usePaymentSettings';

interface Props {
  settings: PaymentSettings | null;
  isLoading: boolean;
  error: string | null;
  // Whether the account has a wallet: the default address to go back to.
  hasWallet: boolean;
  onSave: (address: string | null) => Promise<void>;
}

// Where shoppers' payments go. A white card, so it reads the same in light and dark pages.
export function PaymentSettingsCard({ settings, isLoading, error, hasWallet, onSave }: Props) {
  const [typed, setTyped] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  const shell = 'mb-6 rounded-lg border border-slate-200 bg-white p-4 text-slate-900 shadow-sm';
  if (isLoading) return <div role="status" className={shell}>Loading payment settings...</div>;
  if (!settings) return error ? <p role="alert" className={`${shell} text-sm font-medium text-red-700`}>{error}</p> : null;

  const saved = settings.address ?? '';
  const value = typed ?? saved;
  const changed = value.trim() !== saved;
  const run = async (address: string | null, done: string) => {
    setBusy(true);
    setProblem(null);
    try {
      await onSave(address);
      setTyped(null);
      toast.success(done);
    } catch (e) {
      setProblem(e instanceof Error ? e.message : 'Failed to save the address');
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className={shell} aria-labelledby="payment-settings-heading">
      <h2 id="payment-settings-heading" className="text-lg font-semibold">Payment settings</h2>
      <p className="mt-1 text-sm text-slate-600">Shoppers pay straight to this Stellar address (XLM and USDC, on the Testnet). Only you hold the funds.</p>
      <form className="mt-3 flex flex-col gap-2" onSubmit={(e) => { e.preventDefault(); void run(value.trim(), 'Payment address saved'); }}>
        <Label htmlFor="payment-address">Receiving address</Label>
        <Input id="payment-address" value={value} onChange={(e) => setTyped(e.target.value)} spellCheck={false} autoComplete="off" className="font-mono text-xs" />
        {settings.address === null
          ? <p className="text-sm text-slate-600">No receiving address is set yet. Enter one here, or connect a wallet to your account.</p>
          : settings.isDefault && <p className="text-sm text-slate-600">This is your account&apos;s wallet.</p>}
        <div className="flex flex-wrap gap-2">
          <Button type="submit" size="sm" disabled={busy || !changed || value.trim() === ''}>Save</Button>
          {!settings.isDefault && hasWallet && (
            <Button type="button" size="sm" variant="outline" disabled={busy} onClick={() => { void run(null, 'Payment address reset'); }}>Use my account&apos;s wallet</Button>
          )}
        </div>
      </form>
      {settings.warnings.map((w) => <p key={w} className="mt-2 text-sm font-medium text-amber-800">{w}</p>)}
      {problem && <p role="alert" className="mt-2 text-sm font-medium text-red-700">{problem}</p>}
    </section>
  );
}
