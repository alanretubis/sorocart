'use client';

import React, { useRef, useState } from 'react';
import { ApproximatePrice } from '@/components/storefront/ApproximatePrice';
import { WalletChooser } from '@/components/site/WalletChooser';
import { Button } from '@/components/ui/button';
import { useAvailableWallets } from '@/hooks/useAvailableWallets';
import { acceptDelivery, HeldPaymentError, payIntoHolding } from '@/lib/escrow/browser';
import { HOLDING_FEE, RELEASE_AFTER_DAYS } from '@/lib/escrow/view';
import type { OrderPaymentView } from '@/lib/shopper/orderPayment';
import { explorerTxUrl } from '@/lib/stellar/explorer';
import { VARIAL_INSTALL_URL } from '@/lib/stellar/varial';
import type { StellarWallet } from '@/lib/stellar/wallets';

const longDate = (iso: string) => new Date(iso).toLocaleDateString(undefined, { dateStyle: 'long' });

function Tx({ hash, children }: { hash: string | null; children: string }) {
  return hash && <p className="mt-2 text-sm"><a href={explorerTxUrl('testnet', hash)} target="_blank" rel="noopener noreferrer" className="font-medium underline underline-offset-2">{children}</a></p>;
}

// A payment that waits for the shopper: pay it in, then accept the delivery so the store is paid.
export function HeldPaymentPanel({ handle, number, orderStatus, payment, onPayment, onReload }: {
  handle: string; number: string; orderStatus: string; payment: OrderPaymentView;
  onPayment: (view: OrderPaymentView) => void; onReload: () => void;
}) {
  const wallets = useAvailableWallets();
  const [busy, setBusy] = useState<StellarWallet | null>(null);
  const [problem, setProblem] = useState<HeldPaymentError | null>(null);
  const inFlight = useRef(false);
  const held = payment.held!;
  const total = `${payment.amount} ${payment.assetCode}`;

  const run = async (wallet: StellarWallet, work: typeof payIntoHolding) => {
    if (inFlight.current) return;
    inFlight.current = true;
    setBusy(wallet);
    setProblem(null);
    try {
      const view = await work(handle, number, payment, wallet);
      if (view) onPayment(view); else onReload();
    } catch (error) {
      setProblem(error instanceof HeldPaymentError ? error : new HeldPaymentError('Something went wrong. Please try again.'));
    } finally {
      inFlight.current = false;
      setBusy(null);
    }
  };
  const button = (label: string, work: typeof payIntoHolding) => (
    <>
      <WalletChooser wallets={wallets.map((name) => ({ name, select: () => { void run(name, work); } }))} purpose="pay">
        <Button type="button" className="mt-3 w-full sm:w-auto" disabled={busy !== null} aria-busy={busy !== null} onClick={wallets.length > 1 ? undefined : () => { void run('Varial', work); }}>
          {busy ? `Waiting for ${busy}…` : label}
        </Button>
      </WalletChooser>
      {busy && <p role="status" className="mt-2 text-sm text-slate-600">This can take up to a minute. Keep this page open.</p>}
      {problem && (
        <p role="alert" className="mt-2 text-sm font-medium text-red-700">
          {problem.message}
          {problem.notInstalled && <> <a href={VARIAL_INSTALL_URL} target="_blank" rel="noopener noreferrer" className="underline">Install Varial</a>, then reload this page.</>}
        </p>
      )}
    </>
  );

  if (held.state === 'WAITING') {
    if (orderStatus === 'CANCELLED') return <p className="mt-2 font-medium text-red-700">This order was cancelled. There is nothing to pay.</p>;
    if (!payment.payable) return <p className="mt-2">Paying for this order isn&apos;t available right now. Please try again later.</p>;
    return (
      <>
        <p className="mt-1 text-sm text-slate-600">Stellar Testnet. Pay from a wallet that holds USDC.</p>
        <p className="mt-3 text-sm font-medium text-slate-600">Amount to pay</p>
        <p className="text-3xl font-bold tracking-tight">{total}</p>
        <ApproximatePrice amount={payment.amount} assetCode={payment.assetCode} className="text-sm text-slate-600" />
        <div className="mt-3 rounded-md bg-slate-50 p-3 text-sm">
          <p className="font-medium">Your payment is held until your order arrives.</p>
          <ul className="mt-1 list-disc space-y-1 pl-5 text-slate-700">
            <li>The store is paid when you say you received it.</li>
            <li>{`Without an answer, the store is paid ${RELEASE_AFTER_DAYS} days after it marks the order fulfilled, unless you report a problem.`}</li>
            <li>{`If the order is cancelled, you are refunded, minus a ${HOLDING_FEE} service fee.`}</li>
          </ul>
        </div>
        {button('Pay with wallet', payIntoHolding)}
      </>
    );
  }
  if (held.state === 'HELD') {
    return (
      <>
        <p className="mt-2 flex items-center gap-2 font-semibold text-green-800"><span aria-hidden="true">✓</span>{`Payment received. ${total} is held until your order arrives.`}</p>
        <p className="mt-2 text-sm">
          {held.releaseAfter ? `The store says your order is on its way or delivered. If you don't answer, the store is paid on ${longDate(held.releaseAfter)}.` : 'The store is preparing your order.'}
          {' '}Something wrong? Report a problem below and the money stays held.
        </p>
        <p className="mt-2 text-sm font-medium">Only press this once you have your order. It pays the store and can&apos;t be undone.</p>
        {button('I received my order', acceptDelivery)}
        <Tx hash={payment.txHash}>View your payment</Tx>
      </>
    );
  }
  const message = {
    SENDING_TO_STORE: 'Thank you! The store is being paid…',
    SENDING_BACK: 'Your refund is on its way…',
    RELEASED: 'The store has been paid. Thank you!',
    REFUNDED: `Your payment was refunded, minus the ${HOLDING_FEE} service fee.`,
  }[held.state];
  return (
    <>
      <p role="status" className="mt-2 font-semibold text-green-800">{message}</p>
      <Tx hash={payment.txHash}>View your payment</Tx>
      <Tx hash={held.payoutTxHash}>{held.state === 'REFUNDED' ? 'View your refund' : 'View the payment to the store'}</Tx>
    </>
  );
}
