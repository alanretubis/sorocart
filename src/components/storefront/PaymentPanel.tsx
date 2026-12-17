'use client';

import { ApproximatePrice } from '@/components/storefront/ApproximatePrice';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import { shopperCard } from '@/components/storefront/CartPanel';
import { FREIGHTER_FAILED_MESSAGE, FreighterPayError, payWithFreighter, payWithWallet } from '@/lib/stellar/freighterPay';
import { useAvailableWallets } from '@/hooks/useAvailableWallets';
import { WalletChooser } from '@/components/site/WalletChooser';
import type { StellarWallet } from '@/lib/stellar/wallets';
import type { OrderPaymentView } from '@/lib/shopper/orderPayment';
import { explorerTxUrl } from '@/lib/stellar/explorer';
import { VARIAL_INSTALL_URL } from '@/lib/stellar/varial';
import { HeldPaymentPanel } from '@/components/storefront/HeldPaymentPanel';
import { useStoreTheme } from '@/components/storefront/storeTheme';
import { RefundRecords } from '@/components/storefront/RefundRecords';
import { duplicateLabel, outstandingDuplicates, primaryRefund } from '@/lib/refunds/types';

const POLL_MS = 5_000;
// One missed check is normal; only a run of them is worth telling the shopper.
const MISSES_SHOWN = 3;
const POLL_FOR_MS = 15 * 60 * 1000;
// When the server's answer does not yet account for a sent payment (Horizon slow, the per-order limit, a
// dropped request), the report is sent again after these gaps. Polling settles a first payment anyway; a
// second payment of a paid order is caught only by a report, so it must get through.
const REPORT_RETRY_MS = [6_000, 12_000, 24_000];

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

function TxLink({ network, hash, children = 'View transaction' }: { network: OrderPaymentView['network']; hash: string; children?: string }) {
  return <a href={explorerTxUrl(network, hash)} target="_blank" rel="noopener noreferrer" className="font-medium underline underline-offset-2">{children}</a>;
}

// How to pay an order on Stellar: amount, address, memo and a QR code, kept up to date until it is paid.
export function PaymentPanel({ handle, number, orderStatus, onPayment, onDenied, refresh = 0 }: { handle: string; number: string; orderStatus: string; onPayment?: (view: OrderPaymentView) => void; onDenied?: () => void; refresh?: number }) {
  const [payment, setPayment] = useState<OrderPaymentView | null>(null);
  const [failed, setFailed] = useState(false);
  // The last re-read failed, so what is on screen may be out of date.
  const [stale, setStale] = useState(false);
  const [misses, setMisses] = useState(0);
  const [gaveUp, setGaveUp] = useState(false);
  // Bumped by Check again, which restarts the polling window.
  const [pollRun, setPollRun] = useState(0);
  const theme = useStoreTheme();
  const [qr, setQr] = useState<string | null>(null);
  const [paying, setPaying] = useState<StellarWallet | null>(null);
  const wallets = useAvailableWallets();
  const [payError, setPayError] = useState<string | null>(null);
  // No wallet found when the shopper pressed Pay: show how to install it instead of an error.
  const [noWallet, setNoWallet] = useState(false);
  // Set once a payment left the wallet (or may have): no second payment is offered, polling settles it.
  const [sent, setSent] = useState(false);
  const loaded = useRef(false);
  const inFlight = useRef(false);
  // Tell the page about every payment view, so its progress bar follows the payment.
  const report = useRef(onPayment);
  report.current = onPayment;
  // The order was readable when the page loaded, so a 404 now may mean the session ended. The page checks.
  const denied = useRef(onDenied);
  denied.current = onDenied;
  useEffect(() => { if (payment) report.current?.(payment); }, [payment]);

  const paymentRequests = useRef(0);
  const load = useCallback(async () => {
    paymentRequests.current += 1;
    try {
      const res = await fetch(`/api/shopper/orders/${encodeURIComponent(number)}/payment?store=${encodeURIComponent(handle)}`);
      const data = await res.json();
      // Not while the wallet is open: the sign-in view would replace this panel in the middle of a payment.
      if (res.status === 404 && !inFlight.current) denied.current?.();
      if (!res.ok || !data.payment) throw new Error('load failed');
      loaded.current = true;
      setFailed(false);
      setStale(false);
      setMisses(0);
      setPayment(data.payment);
    } catch {
      // A later poll that fails keeps what is already on screen.
      if (!loaded.current) setFailed(true);
      else { setStale(true); setMisses((n) => n + 1); }
    } finally {
      paymentRequests.current -= 1;
    }
  }, [handle, number]);

  // `refresh` is bumped by the page when the refund records may have changed.
  useEffect(() => { void load(); }, [load, refresh]);

  const retryTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => { if (retryTimer.current) clearTimeout(retryTimer.current); }, []);
  const reportPayment = useCallback(async (txHash: string, attempt: number) => {
    let view: OrderPaymentView | null = null;
    try {
      const res = await fetch(`/api/shopper/orders/${encodeURIComponent(number)}/payment`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ store: handle, txHash }),
      });
      const data = await res.json();
      if (res.ok && data.payment) { view = data.payment as OrderPaymentView; setPayment(view); }
    } catch { /* retried below; polling still settles a first payment */ }
    const accounted = view !== null && (view.txHash === txHash || (view.extraTxHashes ?? []).includes(txHash));
    if (accounted || attempt >= REPORT_RETRY_MS.length) return;
    retryTimer.current = setTimeout(() => { void reportPayment(txHash, attempt + 1); }, REPORT_RETRY_MS[attempt]);
  }, [handle, number]);

  const payNow = async (wallet: StellarWallet) => {
    if (inFlight.current || !payment) return;
    inFlight.current = true;
    setPaying(wallet);
    setPayError(null);
    setNoWallet(false);
    try {
      const { txHash } = await (wallet === 'Varial' ? payWithFreighter(payment) : payWithWallet(payment, wallet));
      setSent(true);
      // The server checks the transaction on Horizon and answers with the order's payment as it now stands.
      await reportPayment(txHash, 0);
    } catch (error) {
      if (error instanceof FreighterPayError) {
        if (error.kind === 'timeout') setSent(true);
        if (error.kind === 'not-installed' && wallet === 'Varial') setNoWallet(true);
        else setPayError(error.message);
      } else setPayError(FREIGHTER_FAILED_MESSAGE);
    } finally {
      inFlight.current = false;
      setPaying(null);
    }
  };

  const sending = payment?.held?.state === 'SENDING_TO_STORE' || payment?.held?.state === 'SENDING_BACK';
  const waiting = payment !== null && payment.payable && (sending || (payment.paymentStatus === 'UNPAID' && orderStatus !== 'CANCELLED'));
  useEffect(() => {
    if (!waiting) return;
    setGaveUp(false);
    const started = Date.now();
    const timer = setInterval(() => {
      if (Date.now() - started >= POLL_FOR_MS) { clearInterval(timer); setGaveUp(true); return; }
      if (paymentRequests.current === 0) void load();
    }, POLL_MS);
    return () => clearInterval(timer);
  }, [waiting, load, pollRun]);

  // The QR encoder is only loaded when there is something to show.
  const uri = waiting ? payment?.uri ?? null : null;
  useEffect(() => {
    if (!uri) { setQr(null); return; }
    let cancelled = false;
    void import('qrcode').then((m) => m.default.toDataURL(uri, { margin: 4, width: 384 })).then((url) => { if (!cancelled) setQr(url); }).catch(() => undefined);
    return () => { cancelled = true; };
  }, [uri]);

  const card = `${shopperCard} border-t-4`;
  const accent = { borderTopColor: theme?.primaryColor ?? '#0f172a' };
  // A cancelled order has nothing to pay.
  const title = payment?.paymentStatus === 'PAID' ? 'Payment and refunds'
    : orderStatus === 'CANCELLED' || payment?.payable === false ? 'Payment' : 'Pay with Stellar';
  const heading = <h2 id="pay-heading" className="text-xl font-semibold">{title}</h2>;
  if (failed && !payment) {
    return (
      <section className={card} style={accent} aria-labelledby="pay-heading">
        {heading}
        <p role="alert" className="mt-2 text-sm font-medium text-red-700">Couldn&apos;t load the payment details.</p>
        <Button type="button" size="sm" className="mt-2" onClick={() => { void load(); }}>Try again</Button>
      </section>
    );
  }
  if (!payment) return <div role="status" className={card} style={accent}>Loading payment details...</div>;

  if (payment.held) {
    return (
      <section className={card} style={accent} aria-labelledby="pay-heading">
        <h2 id="pay-heading" className="text-xl font-semibold">{payment.paymentStatus === 'PAID' ? 'Payment' : title}</h2>
        <HeldPaymentPanel handle={handle} number={number} orderStatus={orderStatus} payment={payment} onPayment={setPayment} onReload={() => { void load(); }} />
      </section>
    );
  }

  const extras = outstandingDuplicates(payment.extraTxHashes ?? [], payment.refunds);
  if (payment.paymentStatus === 'PAID') {
    const cancelled = orderStatus === 'CANCELLED';
    return (
      <section className={card} style={accent} aria-labelledby="pay-heading">
        {heading}
        {cancelled && primaryRefund(payment.refunds)?.state !== 'FULL' ? (
          <p className="mt-2 font-medium text-red-700">{primaryRefund(payment.refunds)?.state === 'PARTIAL' ? `This order was cancelled. Refund remaining: ${primaryRefund(payment.refunds)?.remaining} ${payment.assetCode}.` : 'This order was cancelled. Your payment was received, so contact the store about a refund.'}</p>
        ) : cancelled ? (
          <p className="mt-2 font-medium">This order was cancelled and your payment was refunded.</p>
        ) : (
          <p className="mt-2 flex items-center gap-2 font-semibold text-green-800"><span aria-hidden="true">✓</span>Payment received. Thank you!</p>
        )}
        {payment.txHash && <p className="mt-1 text-sm"><TxLink network={payment.network} hash={payment.txHash} /></p>}
        <h3 className="mt-3 font-semibold">Refund records</h3>
        <RefundRecords summary={payment.refunds} />
        {stale && (
          <div role="alert" className="mt-2 flex flex-wrap items-center gap-2 text-sm">
            <span>Couldn&apos;t refresh the refund records. These are the last ones confirmed.</span>
            <Button type="button" size="sm" variant="outline" onClick={() => { void load(); }}>Try again</Button>
          </div>
        )}
        {extras.length > 0 && (
          <div role="alert" className="mt-3 rounded-md border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900">
            <p className="font-medium">It looks like you paid twice. Contact the store about a refund.</p>
            <ul className="mt-1 flex flex-col gap-1">
              {extras.map((h) => <li key={h} className="[overflow-wrap:anywhere]">{duplicateLabel(h, payment.assetCode, payment.refunds)} · <TxLink network={payment.network} hash={h}>{(payment.extraTxHashes ?? []).length > 1 ? `View transaction ${(payment.extraTxHashes ?? []).indexOf(h) + 1}` : 'View transaction'}</TxLink></li>)}
            </ul>
          </div>
        )}
      </section>
    );
  }
  if (orderStatus === 'CANCELLED') {
    return (
      <section className={card} style={accent} aria-labelledby="pay-heading">
        {heading}
        <p className="mt-2 font-medium text-red-700">This order was cancelled. Please do not send a payment.</p>
      </section>
    );
  }
  if (!payment.payable) {
    return (
      <section className={card} style={accent} aria-labelledby="pay-heading">
        {heading}
        {payment.receivingIssue ? (
          <>
            <p role="status" className="mt-2 text-sm">
              {payment.receivingIssue === 'inactive'
                ? 'The store’s receiving wallet needs to be activated on Stellar Testnet.'
                : 'The store’s receiving wallet needs a trustline for this Testnet USDC.'}
              {' '}Contact the store, then check again.
            </p>
            <Button type="button" variant="outline" size="sm" className="mt-3" onClick={() => { void load(); }}>Check receiving wallet</Button>
          </>
        ) : <p className="mt-2">The store will contact you to arrange payment.</p>}
      </section>
    );
  }
  return (
    <section className={card} style={accent} aria-labelledby="pay-heading">
      {heading}
      <p className="mt-1 text-sm text-slate-600">Stellar Testnet. Pay from a wallet that holds {payment.assetCode}.</p>
      <p className="mt-3 text-sm font-medium text-slate-600">Amount to pay</p>
      <p className="text-3xl font-bold tracking-tight">{`${payment.amount} ${payment.assetCode}`}</p>
      <ApproximatePrice amount={payment.amount} assetCode={payment.assetCode} className="text-sm text-slate-600" />
      {!sent && (
        <WalletChooser wallets={wallets.map((name) => ({ name, select: () => { void payNow(name); } }))} purpose="pay">
          <Button type="button" className="mt-3 w-full sm:w-auto" disabled={paying !== null} aria-busy={paying !== null} onClick={wallets.length > 1 ? undefined : () => { void payNow('Varial'); }}>
            {paying ? `Waiting for ${paying}…` : wallets.length > 1 ? 'Pay with wallet' : 'Pay with Varial'}
          </Button>
        </WalletChooser>
      )}
      {payError && <p role="alert" className="mt-2 text-sm font-medium text-red-700">{payError}</p>}
      {noWallet && (
        <div role="alert" className="mt-3 rounded-md border border-slate-200 bg-slate-50 p-3 text-sm">
          <p className="font-medium">Varial isn&apos;t installed.</p>
          <div className="mt-2 flex flex-wrap items-center gap-2">
            <a href={VARIAL_INSTALL_URL} target="_blank" rel="noopener noreferrer" className="inline-flex h-9 items-center rounded-md bg-slate-900 px-3 font-medium text-white underline-offset-2 hover:underline">
              Install Varial<span className="sr-only"> (opens in a new tab)</span>
            </a>
            <Button type="button" size="sm" variant="outline" onClick={() => window.location.reload()}>I&apos;ve installed it</Button>
          </div>
          <p className="mt-2 text-slate-600">You can also scan the QR with a Stellar Testnet wallet that supports SEP-7 payment links.</p>
        </div>
      )}
      {!sent && (
        <>
          <div className="mt-4 flex flex-col gap-4 sm:flex-row sm:items-start">
            {/* eslint-disable-next-line @next/next/no-img-element -- a generated data: URL, which next/image cannot optimise */}
            {qr && <img src={qr} alt={`QR code to pay order #${number}`} width={224} height={224} className="aspect-square h-auto w-full max-w-56 shrink-0 rounded-md border border-slate-200 bg-white sm:w-44 lg:w-56" />}
            <div className="min-w-0 flex-1">
              <p className="text-sm font-medium">Scan with a compatible Stellar wallet</p>
              <p className="mt-1 text-xs text-muted-foreground">Use a wallet that supports SEP-7 payment links on Stellar Testnet.</p>
              {uri && <div className="mt-2"><CopyButton label="Copy Stellar payment link" text={uri} /></div>}
              <dl className="mt-2 grid gap-x-3 gap-y-2 text-sm sm:grid-cols-[max-content_1fr]">
                {payment.usdcIssuer && (<><dt className="font-medium">Asset issuer</dt><dd className="break-all font-mono text-xs">{`Issuer ${payment.usdcIssuer}`}</dd></>)}
                <dt className="font-medium">Send to</dt>
                <dd className="flex flex-wrap items-center gap-2"><code className="break-all text-xs">{payment.destination}</code><CopyButton label="Copy address" text={payment.destination ?? ''} /></dd>
                <dt className="font-medium">Memo (text)</dt>
                <dd className="flex flex-wrap items-center gap-2"><code className="text-sm font-semibold">{payment.memo}</code><CopyButton label="Copy memo" text={payment.memo ?? ''} /></dd>
              </dl>
            </div>
          </div>
          <p className="mt-3 rounded-md bg-amber-50 px-3 py-2 text-sm font-medium text-amber-900">Include the memo exactly, or the store cannot match your payment.</p>
        </>
      )}
      {gaveUp ? (
        <div className="mt-3 flex flex-wrap items-center gap-2 text-sm">
          <span>Still waiting?</span>
          <Button type="button" size="sm" variant="outline" onClick={() => { void load(); setPollRun((n) => n + 1); }}>Check again</Button>
        </div>
      ) : (
        <p role="status" className="mt-3 flex items-center gap-2 text-sm">
          <span aria-hidden="true" className="h-2 w-2 shrink-0 rounded-full bg-amber-500 ring-4 ring-amber-200 motion-safe:animate-pulse" />
          {misses >= MISSES_SHOWN ? `${sent ? 'Payment sent. ' : ''}Couldn't check for your payment. Still trying. If you already paid, don't pay again.`
            : sent ? 'Payment sent. Waiting for the network to confirm it…' : 'Watching for your payment…'}
        </p>
      )}
    </section>
  );
}
