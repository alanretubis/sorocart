// Browser-side checks before any money moves. The server repeats them; nothing here uses floating point.
const AMOUNT = /^(?:0|[1-9]\d{0,12})(?:\.\d{1,7})?$/;
const units = (value: string): bigint => {
  const [whole, fraction = ''] = value.split('.');
  return BigInt(whole) * BigInt(10_000_000) + BigInt(fraction.padEnd(7, '0'));
};

/** Why `value` cannot be refunded from `remaining`, or null when it can. */
export function refundAmountProblem(value: string, remaining: string, assetCode: string): string | null {
  if (!AMOUNT.test(value)) return 'Enter a positive amount with at most seven decimal places.';
  if (units(value) === BigInt(0)) return 'Enter an amount greater than zero.';
  if (units(value) > units(remaining)) return `Enter at most ${remaining} ${assetCode}, the amount not yet refunded.`;
  return null;
}
export const isTransactionHash = (value: string): boolean => /^[a-f0-9]{64}$/i.test(value);
