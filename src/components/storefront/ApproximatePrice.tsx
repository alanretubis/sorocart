'use client';

import { useEffect, useState } from 'react';
import { approximate, type Rates } from '@/lib/approximatePrice';

const KEEP_MS = 5 * 60_000;
let kept: { until: number; rates: Promise<Rates | null> } | null = null;

// One request serves every price on the page. A failure is forgotten, so the next price shown asks again.
function pageRates(): Promise<Rates | null> {
  if (kept && Date.now() < kept.until) return kept.rates;
  const rates = fetch('/api/rates')
    .then(async (response) => (response.ok ? ((await response.json()) as { rates: Rates | null }).rates : null))
    .catch(() => null);
  const entry = { until: Date.now() + KEEP_MS, rates };
  kept = entry;
  void rates.then((found) => { if (!found && kept === entry) kept = null; });
  return rates;
}

// Roughly what a price is worth in everyday money. The asset amount beside it is what the shopper pays.
export function ApproximatePrice({ amount, assetCode, className }: { amount: string | number; assetCode: string; className?: string }) {
  const [rates, setRates] = useState<Rates | null>(null);
  useEffect(() => {
    let shown = true;
    void pageRates().then((found) => { if (shown) setRates(found); });
    return () => { shown = false; };
  }, []);
  const text = rates && approximate(amount, assetCode, rates, navigator.language);
  return text ? <p className={className}>About {text}</p> : null;
}
