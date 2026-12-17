'use client';

import React, { useState } from 'react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { HOLDING_FEE, RELEASE_AFTER_DAYS } from '@/lib/escrow/view';
import type { PaymentSettings } from '@/hooks/usePaymentSettings';

interface Props {
  settings: PaymentSettings | null;
  isLoading: boolean;
  error: string | null;
  // Whether the account has a wallet: the default address to go back to.
  hasWallet: boolean;
  onSave: (address: string | null) => Promise<void>;
  onHold?: (on: boolean) => Promise<void>;
}

// Where shoppers' payments go. A white card, so it reads the same in light and dark pages.
export function PaymentSettingsCard({ settings, isLoading, error, hasWallet, onSave, onHold }: Props) {
  const [typed, setTyped] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  const shell = 'mb-6 rounded-lg border border-slate-200 bg-white p-4 text-slate-900 shadow-sm';
  if (isLoading) return <div role="status" className={shell}>Loading payment settings...</div>;
  if (!settings) return error ? <p role="alert" className={`${shell} text-sm font-medium text-red-700`}>{error}</p> : null;

  const saved = settings.address ?? '';
  const value = typed ?? saved;
  const changed = value.trim() !== saved;
  const run = async (save: () => Promise<void>, done: string) => {
    setBusy(true);
    setProblem(null);
    try {
      await save();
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
      <p className="mt-1 text-sm text-slate-600">{settings.holdPayments ? 'You are paid at this Stellar address (Testnet): XLM straight away, USDC once the shopper accepts delivery.' : 'Shoppers pay straight to this Stellar address (XLM and USDC, on the Testnet). Only you hold the funds.'}</p>
      <form className="mt-3 flex flex-col gap-2" onSubmit={(e) => { e.preventDefault(); void run(() => onSave(value.trim()), 'Payment address saved'); }}>
        <Label htmlFor="payment-address">Receiving address</Label>
        <Input id="payment-address" value={value} onChange={(e) => setTyped(e.target.value)} spellCheck={false} autoComplete="off" className="font-mono text-xs" />
        {settings.address === null
          ? <p className="text-sm text-slate-600">No receiving address is set yet. Enter one here, or connect a wallet to your account.</p>
          : settings.isDefault && <p className="text-sm text-slate-600">This is your account&apos;s wallet.</p>}
        <div className="flex flex-wrap gap-2">
          <Button type="submit" size="sm" disabled={busy || !changed || value.trim() === ''}>Save</Button>
          {!settings.isDefault && hasWallet && (
            <Button type="button" size="sm" variant="outline" disabled={busy} onClick={() => { void run(() => onSave(null), 'Payment address reset'); }}>Use my account&apos;s wallet</Button>
          )}
        </div>
      </form>
      {onHold && (settings.holdingAvailable || settings.holdPayments) && (
        <div className="mt-4 border-t border-slate-200 pt-4">
          <label className="flex items-start gap-3">
            <input type="checkbox" className="mt-1 h-4 w-4 shrink-0" checked={settings.holdPayments === true} disabled={busy} aria-describedby="hold-payments-help"
              onChange={(e) => { const on = e.target.checked; void run(() => onHold(on), on ? 'New USDC payments will be held until delivery' : 'New USDC payments go straight to you'); }} />
            <span className="text-sm font-medium">Hold USDC payments until delivery</span>
          </label>
          <p id="hold-payments-help" className="mt-1 pl-7 text-sm text-slate-600">
            {`Shoppers pay into a Stellar contract, and you are paid when they accept delivery, or ${RELEASE_AFTER_DAYS} days after you mark the order fulfilled if they don't answer. Cancelled orders are refunded automatically. The service keeps ${HOLDING_FEE} of each payment or refund. Orders already placed don't change.`}
          </p>
        </div>
      )}
      {settings.warnings.map((w) => <p key={w} className="mt-2 text-sm font-medium text-amber-800">{w}</p>)}
      {problem && <p role="alert" className="mt-2 text-sm font-medium text-red-700">{problem}</p>}
    </section>
  );
}
