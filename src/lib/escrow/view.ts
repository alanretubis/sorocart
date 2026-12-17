// Client-safe: what the order pages show about a held payment.
export const RELEASE_AFTER_DAYS = 14;
export const HOLDING_FEE = '0.3%';

// SENDING_*: decided, on its way.
export type HeldState = 'WAITING' | 'HELD' | 'SENDING_TO_STORE' | 'SENDING_BACK' | 'RELEASED' | 'REFUNDED';
export interface HeldView {
  state: HeldState;
  contractId: string | null;
  // When the store is paid without an answer, once the order is fulfilled.
  releaseAfter: string | null;
  payoutTxHash: string | null;
}

export interface HeldRow {
  status: 'WAITING' | 'HELD' | 'RELEASED' | 'REFUNDED'; intent: 'RELEASE' | 'REFUND' | null;
  contractId: string | null; releaseAfter: Date | null; payoutTxHash: string | null;
}

export function heldView(row: HeldRow | null | undefined): HeldView | null {
  if (!row) return null;
  const sending = row.status === 'HELD' && row.intent;
  const settled = row.status === 'RELEASED' || row.status === 'REFUNDED';
  return {
    state: sending ? (row.intent === 'RELEASE' ? 'SENDING_TO_STORE' : 'SENDING_BACK') : row.status,
    contractId: row.contractId,
    releaseAfter: row.status === 'HELD' && !row.intent ? row.releaseAfter?.toISOString() ?? null : null,
    payoutTxHash: settled ? row.payoutTxHash : null,
  };
}
export const HELD_SELECT = { status: true, intent: true, contractId: true, releaseAfter: true, payoutTxHash: true } as const;
