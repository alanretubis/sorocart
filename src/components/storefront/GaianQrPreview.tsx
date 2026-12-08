'use client';

import { useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from '@/components/ui/dialog';
import { Label } from '@/components/ui/label';
import { gaianEligibility, type GaianStatus } from '@/lib/gaian/eligibility';

// Simulation fixtures. The live pilot discovers routes from Gaian.
const markets: ReadonlyArray<{ label: string; locale: string; currency: string; status: GaianStatus }> = [
  { label: 'Philippines · QR Ph', locale: 'en-PH', currency: 'PHP', status: 'APPROVED' },
  { label: 'Vietnam · VietQR', locale: 'vi-VN', currency: 'VND', status: 'APPROVED' },
  { label: 'Brazil · Pix', locale: 'pt-BR', currency: 'BRL', status: 'APPROVED' },
  { label: 'Argentina · Transferencias 3.0', locale: 'es-AR', currency: 'ARS', status: 'APPROVED' },
  { label: 'Peru · Yape', locale: 'es-PE', currency: 'PEN', status: 'APPROVED' },
  { label: 'Peru · Plin', locale: 'es-PE', currency: 'PEN', status: 'APPROVED' },
  { label: 'Thailand · PromptPay', locale: 'th-TH', currency: 'THB', status: 'APPROVED' },
  { label: 'Indonesia · QRIS', locale: 'id-ID', currency: 'IDR', status: 'PENDING' },
  { label: 'Colombia · Bre-B', locale: 'es-CO', currency: 'COP', status: 'REJECTED' },
];

const instructions: Record<ReturnType<typeof gaianEligibility>, string> = {
  verify: 'Verify your identity to use local QR payments.',
  'identity-pending': 'Your identity verification is under review.',
  'identity-rejected': 'Identity verification was declined. Contact support for help.',
  'market-pending': 'Your identity is verified. Payment access for this market is under review.',
  'market-unavailable': 'Your identity is verified. Payment access for this market is unavailable.',
  eligible: 'Your identity and market access are verified. You’re eligible to request a QR quote.',
};

export function GaianQrPreview() {
  const [selection, setSelection] = useState(0);
  const [identity, setIdentity] = useState<GaianStatus>('NOT_STARTED');
  const [reviewResult, setReviewResult] = useState<'APPROVED' | 'REJECTED' | null>(null);
  const checkStatus = useRef<HTMLButtonElement>(null);
  const market = markets[selection];
  const eligibility = gaianEligibility(identity, market.status);
  const currencyExample = new Intl.NumberFormat(market.locale, { style: 'currency', currency: market.currency }).format(100);

  function submitVerification(result: 'APPROVED' | 'REJECTED') {
    setReviewResult(result);
    setIdentity('PENDING');
  }

  return (
    <details className="rounded-md border border-border p-3 text-sm">
      <summary className="min-h-8 cursor-pointer font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">Local QR payment preview</summary>
      <p className="mt-1 text-muted-foreground">Test simulation. No identity documents or payments are collected.</p>
      <div className="mt-3 grid gap-2">
        <Label htmlFor="gaian-preview-market">QR payment market</Label>
        <select id="gaian-preview-market" value={selection} onChange={(event) => setSelection(Number(event.currentTarget.value))}
          className="h-10 w-full min-w-0 rounded-md border border-input bg-background px-2 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
          {markets.map(({ label, currency }, index) => <option key={label} value={index}>{label} ({currency})</option>)}
        </select>
        <p className="text-muted-foreground">Local amount example · <span lang={market.locale}>{currencyExample}</span></p>
        <p role="status">{instructions[eligibility]}</p>
        <div className="flex flex-wrap gap-2">
          <Dialog>
            <DialogTrigger asChild>
              <Button type="button" variant="outline" disabled={identity !== 'NOT_STARTED'}>Verify identity</Button>
            </DialogTrigger>
            <DialogContent className="max-w-[calc(100%-2rem)] rounded-lg sm:max-w-md" onCloseAutoFocus={(event) => {
              if (checkStatus.current?.disabled !== false) return;
              event.preventDefault();
              checkStatus.current.focus();
            }}>
              <DialogHeader>
                <DialogTitle>Simulated hosted verification</DialogTitle>
                <DialogDescription>Choose a test outcome to see what happens when you return to checkout.</DialogDescription>
              </DialogHeader>
              <div className="flex flex-wrap gap-2">
                <DialogClose asChild><Button type="button" onClick={() => submitVerification('APPROVED')}>Simulate approval</Button></DialogClose>
                <DialogClose asChild><Button type="button" variant="outline" onClick={() => submitVerification('REJECTED')}>Simulate rejection</Button></DialogClose>
              </div>
            </DialogContent>
          </Dialog>
          <Button ref={checkStatus} type="button" variant="outline" disabled={identity !== 'PENDING'} onClick={() => {
            if (reviewResult) setIdentity(reviewResult);
          }}>Check status</Button>
          {identity !== 'NOT_STARTED' && <Button type="button" variant="ghost" onClick={() => {
            setIdentity('NOT_STARTED');
            setReviewResult(null);
          }}>Reset preview</Button>}
        </div>
      </div>
    </details>
  );
}
