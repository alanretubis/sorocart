import { formatDate, formatMoney, type MerchantInvoiceView } from '@/lib/platformAdmin/view';

export function InvoiceSummary({ invoice }: { invoice: MerchantInvoiceView }) {
  return (
    <div className="min-w-0 space-y-1 text-sm">
      <p className="break-words font-medium">{invoice.planName} · {formatMoney(invoice.priceCents)} · {invoice.voidedAt ? 'Voided' : 'Issued'}</p>
      <p>Period {formatDate(invoice.periodStart)} to {formatDate(invoice.periodEnd)} UTC</p>
      <p className="text-muted-foreground">Issued {formatDate(invoice.issuedAt)} UTC</p>
      {invoice.voidedAt && <p className="text-muted-foreground">Voided {formatDate(invoice.voidedAt)} UTC</p>}
      <p className="break-all font-mono text-xs text-muted-foreground">Invoice ID {invoice.id}</p>
    </div>
  );
}
