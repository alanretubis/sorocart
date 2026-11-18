'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import { shopperCard } from '@/components/storefront/CartPanel';
import { FREIGHTER_FAILED_MESSAGE, FreighterPayError, payWithFreighter } from '@/lib/stellar/freighterPay';
import type { OrderPaymentView } from '@/lib/shopper/orderPayment';

const POLL_MS = 5_000;
const POLL_FOR_MS = 15 * 60 * 1000;

function CopyButton({ label, text }: { label: string; text: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <>
      <Button type="button" size="sm" variant="outline" aria-label={label} onClick={() => {
        void navigator.clipboard?.writeText(text).then(() => { setCopied(true); setTimeout(() => setCopied(false), 2000); }).catch(() => undefined);
      }}>Copy</Button>
      <span aria-live="polite" className="text-xs text-slate-600">{copied ? 'Copied' : ''}</span>
    </>
  );
}

// How to pay an order on Stellar: amount, address, memo and a QR code, kept up to date until it is paid.
export function PaymentPanel({ publicKey, number, orderStatus, onPayment }: { publicKey: string; number: string; orderStatus: string; onPayment?: (view: OrderPaymentView) => void }) {
  const [payment, setPayment] = useState<OrderPaymentView | null>(null);
  const [failed, setFailed] = useState(false);
  const [gaveUp, setGaveUp] = useState(false);
  const [qr, setQr] = useState<string | null>(null);
  const [paying, setPaying] = useState(false);
  const [payError, setPayError] = useState<string | null>(null);
  // Set once a payment left the wallet (or may have): no second payment is offered, polling settles it.
  const [sent, setSent] = useState(false);
  const loaded = useRef(false);
  const inFlight = useRef(false);
  // Tell the page about every payment view, so its progress bar follows the payment.
  const report = useRef(onPayment);
  report.current = onPayment;
  useEffect(() => { if (payment) report.current?.(payment); }, [payment]);

  const load = useCallback(async () => {
    try {
      const res = await fetch(`/api/shopper/orders/${encodeURIComponent(number)}/payment?store=${encodeURIComponent(publicKey)}`);
      const data = await res.json();
      if (!res.ok || !data.payment) throw new Error('load failed');
      loaded.current = true;
      setFailed(false);
      setPayment(data.payment);
    } catch {
      // A later poll that fails keeps what is already on screen.
      if (!loaded.current) setFailed(true);
    }
  }, [publicKey, number]);

  useEffect(() => { void load(); }, [load]);

  const payNow = async () => {
    if (inFlight.current || !payment) return;
    inFlight.current = true;
    setPaying(true);
    setPayError(null);
    try {
      const { txHash } = await payWithFreighter(payment);
      setSent(true);
      // The server checks the transaction on Horizon; if it cannot yet, the regular polling will.
      try {
        const res = await fetch(`/api/shopper/orders/${encodeURIComponent(number)}/payment`, {
          method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ store: publicKey, txHash }),
        });
        const data = await res.json();
        if (res.ok && data.payment) setPayment(data.payment);
      } catch { /* polling picks it up */ }
    } catch (error) {
      if (error instanceof FreighterPayError) {
        if (error.kind === 'timeout') setSent(true);
        setPayError(error.message);
      } else setPayError(FREIGHTER_FAILED_MESSAGE);
    } finally {
      inFlight.current = false;
      setPaying(false);
    }
  };

  const waiting = payment !== null && payment.payable && payment.paymentStatus === 'UNPAID' && orderStatus !== 'CANCELLED';
  useEffect(() => {
    if (!waiting) return;
    const started = Date.now();
    const timer = setInterval(() => {
      if (Date.now() - started >= POLL_FOR_MS) { clearInterval(timer); setGaveUp(true); return; }
      void load();
    }, POLL_MS);
    return () => clearInterval(timer);
  }, [waiting, load]);

  // The QR encoder is only loaded when there is something to show.
  const uri = waiting ? payment?.uri ?? null : null;
  useEffect(() => {
    if (!uri) { setQr(null); return; }
    let cancelled = false;
    void import('qrcode').then((m) => m.default.toDataURL(uri, { margin: 1, width: 220 })).then((url) => { if (!cancelled) setQr(url); }).catch(() => undefined);
    return () => { cancelled = true; };
  }, [uri]);

  if (failed && !payment) {
    return (
      <section className={`${shopperCard}`} aria-labelledby="pay-heading">
        <h2 id="pay-heading" className="text-xl font-semibold">Pay with Stellar</h2>
        <p role="alert" className="mt-2 text-sm font-medium text-red-700">Couldn&apos;t load the payment details.</p>
        <Button type="button" size="sm" className="mt-2" onClick={() => { void load(); }}>Try again</Button>
      </section>
    );
  }
  if (!payment) return <div role="status" className={`${shopperCard}`}>Loading payment details...</div>;

  const heading = <h2 id="pay-heading" className="text-xl font-semibold">Pay with Stellar</h2>;
  if (payment.paymentStatus === 'PAID') {
    return (
      <section className={`${shopperCard}`} aria-labelledby="pay-heading">
        {heading}
        <p className="mt-2 font-medium text-green-800">Payment received. Thank you!</p>
        {payment.txHash && <p className="mt-1 break-all text-xs text-slate-600">{`Transaction: ${payment.txHash}`}</p>}
      </section>
    );
  }
  if (orderStatus === 'CANCELLED') {
    return (
      <section className={`${shopperCard}`} aria-labelledby="pay-heading">
        {heading}
        <p className="mt-2 font-medium text-red-700">This order was cancelled. Please do not send a payment.</p>
      </section>
    );
  }
  if (!payment.payable) {
    return (
      <section className={`${shopperCard}`} aria-labelledby="pay-heading">
        {heading}
        <p className="mt-2">The store will contact you to arrange payment.</p>
      </section>
    );
  }
  return (
    <section className={`${shopperCard}`} aria-labelledby="pay-heading">
      {heading}
      <p className="mt-1 text-sm text-slate-600">Stellar Testnet. Pay from a wallet that holds {payment.assetCode}.</p>
      {!sent && (
        <div className="mt-3">
          <Button type="button" className="w-full sm:w-auto" disabled={paying} aria-busy={paying} onClick={() => { void payNow(); }}>
            {paying ? 'Waiting for Freighter…' : 'Pay with Freighter'}
          </Button>
          <p className="mt-2 text-sm text-slate-600">Or scan the QR code below with any Stellar wallet.</p>
        </div>
      )}
      {payError && <p role="alert" className="mt-2 text-sm font-medium text-red-700">{payError}</p>}
      <dl className="mt-3 grid gap-x-3 gap-y-2 text-sm sm:grid-cols-[max-content_1fr]">
        <dt className="font-medium">Amount</dt><dd className="font-semibold">{`${payment.amount} ${payment.assetCode}`}</dd>
        {payment.usdcIssuer && (<><dt className="font-medium">Asset issuer</dt><dd className="break-all font-mono text-xs">{`Issuer ${payment.usdcIssuer}`}</dd></>)}
        <dt className="font-medium">Send to</dt>
        <dd className="flex flex-wrap items-center gap-2"><code className="break-all text-xs">{payment.destination}</code><CopyButton label="Copy address" text={payment.destination ?? ''} /></dd>
        <dt className="font-medium">Memo (text)</dt>
        <dd className="flex flex-wrap items-center gap-2"><code className="text-sm font-semibold">{payment.memo}</code><CopyButton label="Copy memo" text={payment.memo ?? ''} /></dd>
      </dl>
      <p className="mt-2 text-sm font-medium text-amber-800">Include the memo exactly, or the store cannot match your payment.</p>
      {/* eslint-disable-next-line @next/next/no-img-element -- a generated data: URL, which next/image cannot optimise */}
      {qr && <img src={qr} alt={`QR code to pay order #${number}`} width={220} height={220} className="mt-3 h-[220px] w-[220px]" />}
      {gaveUp ? (
        <p className="mt-3 text-sm">Still waiting? Reload this page to keep checking.</p>
      ) : (
        <p role="status" className="mt-3 text-sm">{sent ? 'Payment sent. Waiting for the network to confirm it…' : 'Waiting for payment…'}</p>
      )}
    </section>
  );
}
