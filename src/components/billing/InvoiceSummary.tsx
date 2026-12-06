import type { ReactNode } from 'react';
import { formatDate, formatMoney, paidInvoiceCents, type InvoicePaymentView, type MerchantInvoiceView } from '@/lib/platformAdmin/view';

export function InvoiceSummary({ invoice, paymentAction }: {
  invoice: MerchantInvoiceView;
  paymentAction?: (payment: InvoicePaymentView) => ReactNode;
}) {
  const paid = paidInvoiceCents(invoice.payments);
  const balance = invoice.priceCents - paid;
  const status = invoice.voidedAt ? 'Voided' : balance === 0 ? 'Paid' : paid ? 'Partially paid' : 'Issued';
  return (
    <div className="min-w-0 space-y-1 text-sm">
      <p className="break-words font-medium">{invoice.planName} · {formatMoney(invoice.priceCents)} · {status}</p>
      <p>Period {formatDate(invoice.periodStart)} to {formatDate(invoice.periodEnd)} UTC</p>
      <p className="text-muted-foreground">Issued {formatDate(invoice.issuedAt)} UTC</p>
      {invoice.voidedAt && <p className="text-muted-foreground">Voided {formatDate(invoice.voidedAt)} UTC</p>}
      <p className="break-all font-mono text-xs text-muted-foreground">Invoice ID {invoice.id}</p>
      {!invoice.voidedAt && <p>Recorded payments {formatMoney(paid)} · Balance due {formatMoney(balance)}</p>}
      {invoice.payments.length > 0 && (
        <details className="py-2">
          <summary className="cursor-pointer font-medium">Payment history</summary>
          <ul className="mt-2 space-y-2 border-l pl-3">
            {invoice.payments.map((payment) => (
              <li key={payment.id}>
                <p className="break-words">{formatMoney(payment.amountCents)} · {payment.reference}{payment.reversedAt ? ' · Reversed' : ''}</p>
                <p className="text-muted-foreground">Received {formatDate(payment.receivedOn)} UTC</p>
                {payment.reversedAt
                  ? <p className="text-muted-foreground">Reversed {formatDate(payment.reversedAt)} UTC</p>
                  : paymentAction?.(payment)}
              </li>
            ))}
          </ul>
        </details>
      )}
    </div>
  );
}
