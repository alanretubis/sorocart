// What the page and the API share about cash-outs.
export interface CashOutQuote { id: string; amount: string; fee: string; fiatAmount: number; fiatCurrency: string; bankName: string | null; accountName: string | null; accountEnd: string | null; expiresAt: string }
export type CashOutState = 'sent' | 'paid' | 'failed' | 'not-sent';
export interface CashOutView { id: string; state: CashOutState; amount: string; fiatAmount: number; fiatCurrency: string; bankName: string | null; accountEnd: string | null; txHash: string | null; createdAt: string }
export interface PreparedCashOut { transaction: string; payer: string; amount: string; usdcIssuer: string; networkPassphrase: string }

// Gaian's public sample for its sandbox, not anybody's account.
export const SAMPLE_CODE = '00020101021238600010A00000072701300006970407011697040000000000180208QRIBFTTA53037045802VN63047A5B';
export const fiat = (amount: number, currency: string) => `${amount.toLocaleString('en-US', { maximumFractionDigits: 2 })} ${currency}`;
