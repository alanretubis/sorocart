'use client';

import { useEffect, useState, type ReactNode } from 'react';
import Link from 'next/link';

// A link to /pricing, shown once the server says the page is available. Nothing is shown before that, or if asking fails.
export function PricingLink({ className, children }: { className?: string; children: ReactNode }) {
  const [visible, setVisible] = useState(false);
  useEffect(() => {
    const controller = new AbortController();
    fetch('/api/pricing', { cache: 'no-store', signal: controller.signal })
      .then(async (response) => { if (response.ok && (await response.json()).visible === true && !controller.signal.aborted) setVisible(true); })
      .catch(() => { /* the link stays hidden */ });
    return () => controller.abort();
  }, []);
  return visible ? <Link href="/pricing" className={className}>{children}</Link> : null;
}
