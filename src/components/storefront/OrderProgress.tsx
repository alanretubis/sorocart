'use client';

import React from 'react';
import { readableTextOn } from '@/lib/blockLayout';
import { orderSteps } from '@/lib/shopper/orderSteps';
import { useStoreTheme } from '@/components/storefront/storeTheme';

type Props = Parameters<typeof orderSteps>[0];

// Placed → Pay → Fulfilled, accented with the store's colour. Done steps are filled with it (text picked for
// contrast), the current one is outlined with it, and later ones are plain.
export function OrderProgress(props: Props) {
  const theme = useStoreTheme();
  const accent = theme?.primaryColor ?? '#0f172a';
  const onAccent = readableTextOn(accent);
  const result = orderSteps(props);
  if (result.cancelled) {
    return <p className="mt-3 inline-flex rounded-full bg-red-50 px-3 py-1 text-sm font-semibold text-red-700">Cancelled</p>;
  }
  return (
    <ol aria-label="Order progress" className="mt-3 grid grid-cols-3 gap-2 text-xs sm:text-sm">
      {result.steps.map((step) => {
        const style = step.state === 'done' ? { backgroundColor: accent, borderColor: accent, color: onAccent }
          : step.state === 'current' ? { borderColor: accent } : undefined;
        return (
          <li
            key={step.label}
            aria-current={step.state === 'current' ? 'step' : undefined}
            style={style}
            className={`flex items-center justify-center rounded-full border-2 px-2 py-1 text-center leading-tight ${
              step.state === 'current' ? 'bg-white font-semibold text-slate-900' : step.state === 'done' ? 'font-semibold' : 'border-transparent bg-slate-100 text-slate-600'
            }`}
          >
            {step.state === 'done' && <span aria-hidden="true" className="mr-1">✓</span>}
            {step.label}
            <span className="sr-only">{step.state === 'done' ? ' (done)' : step.state === 'current' ? ' (current step)' : ' (not yet)'}</span>
          </li>
        );
      })}
    </ol>
  );
}
