const SCALE = BigInt(10_000_000);
const ZERO = BigInt(0);

export function atoms(value: string) {
  const [whole, fraction = ''] = value.replace(/^-/, '').split('.');
  const count = BigInt(whole) * SCALE + BigInt(fraction.padEnd(7, '0'));
  return value.startsWith('-') ? -count : count;
}

export function assetAmount(value: bigint) {
  const unsigned = value < ZERO ? -value : value;
  const fraction = String(unsigned % SCALE).padStart(7, '0').replace(/0+$/, '');
  return `${value < ZERO ? '-' : ''}${unsigned / SCALE}${fraction ? '.' + fraction : ''}`;
}

export function statementBalance(net: string, payments: { amount: string; reversedAt: Date | null }[]) {
  const total = atoms(net);
  const paid = payments.reduce((sum, payment) => sum + (payment.reversedAt ? ZERO : atoms(payment.amount)), ZERO);
  const due = total > ZERO ? total - paid : ZERO;
  const status = total < ZERO ? 'Credit carried forward'
    : total === ZERO ? 'No payment due'
      : due === ZERO ? 'Paid'
        : paid > ZERO ? 'Partially paid' : 'Due';
  return { paid: assetAmount(paid), due: assetAmount(due), status };
}
