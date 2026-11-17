import { useEffect, useRef, useState } from 'react';
import type { OwnerOrderView } from '@/lib/ownerOrders';

export interface UseOrdersResult {
  orders: OwnerOrderView[];
  pendingCount: number;
  truncated: boolean;
  isLoading: boolean;
  error: string | null;
  fulfill: (number: number) => Promise<void>;
  cancel: (number: number) => Promise<void>;
}

// The signed-in owner's orders. Call this ONCE per page and pass the result down, like useProducts.
export function useOrders(publicKey: string | null): UseOrdersResult {
  const activeKey = useRef(publicKey);
  activeKey.current = publicKey;
  const [orders, setOrders] = useState<OwnerOrderView[]>([]);
  const ordersRef = useRef(orders);
  ordersRef.current = orders;
  const [pendingCount, setPendingCount] = useState(0);
  const [truncated, setTruncated] = useState(false);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    // This hook outlives wallet switches, so the previous wallet's orders go at once.
    setOrders([]); setPendingCount(0); setTruncated(false); setError(null);
    if (!publicKey) { setIsLoading(false); return; }
    let cancelled = false;
    setIsLoading(true);
    (async () => {
      try {
        const res = await fetch('/api/store/orders');
        if (res.status === 401) window.dispatchEvent(new Event('sorocart-session-expired'));
        const data = await res.json().catch(() => ({}));
        if (cancelled) return;
        if (!res.ok || !Array.isArray(data.orders)) { setError("Couldn't load your orders."); return; }
        setOrders(data.orders);
        setPendingCount(typeof data.pendingCount === 'number' ? data.pendingCount : 0);
        setTruncated(data.truncated === true);
      } catch {
        if (!cancelled) setError("Couldn't load your orders.");
      } finally {
        if (!cancelled) setIsLoading(false);
      }
    })();
    return () => { cancelled = true; };
  }, [publicKey]);

  // The list changes only on confirmed success, and only if the wallet is still the same one.
  const change = async (number: number, action: 'fulfill' | 'cancel') => {
    if (!publicKey || activeKey.current !== publicKey) return;
    const owner = publicKey;
    const res = await fetch(`/api/store/orders/${number}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action }),
    });
    if (!res.ok) {
      if (res.status === 401 && activeKey.current === owner) window.dispatchEvent(new Event('sorocart-session-expired'));
      const data = await res.json().catch(() => ({}));
      throw new Error(data.error || 'Failed to update the order');
    }
    const data = await res.json();
    if (!data.order || activeKey.current !== owner) return;
    const before = ordersRef.current.find((o) => o.number === number);
    if (before?.status === 'PENDING' && data.order.status !== 'PENDING') setPendingCount((n) => Math.max(0, n - 1));
    setOrders((prev) => prev.map((o) => (o.number === number ? data.order : o)));
  };

  return { orders, pendingCount, truncated, isLoading, error, fulfill: (n) => change(n, 'fulfill'), cancel: (n) => change(n, 'cancel') };
}
