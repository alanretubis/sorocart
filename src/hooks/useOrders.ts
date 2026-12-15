import { useCallback, useEffect, useRef, useState } from 'react';
import type { OwnerOrderView } from '@/lib/ownerOrders';
import { ACCOUNT_CHANGED_MESSAGE, isAccountChanged, ownerFetch } from '@/lib/ownerFetch';

export interface UseOrdersResult {
  orders: OwnerOrderView[];
  pendingCount: number;
  truncated: boolean;
  // Orders with a non-closed issue, and those with something unread for the owner.
  issueCount: number;
  unreadIssueCount: number;
  isLoading: boolean;
  error: string | null;
  fulfill: (number: number) => Promise<void>;
  cancel: (number: number) => Promise<void>;
  // The owner opened that order's issue thread (the server marked it read): clear its marker here too.
  markIssueRead: (number: number) => void;
}

// The signed-in owner's orders of one store (storeId; null means the first store). Call this ONCE per page and
// pass the result down, like useProducts.
export function useOrders(publicKey: string | null, storeId: string | null = null): UseOrdersResult {
  const scope = publicKey === null ? null : `${publicKey}|${storeId ?? ''}`;
  const activeKey = useRef(scope);
  activeKey.current = scope;
  const [orders, setOrders] = useState<OwnerOrderView[]>([]);
  const ordersRef = useRef(orders);
  ordersRef.current = orders;
  const [pendingCount, setPendingCount] = useState(0);
  const [truncated, setTruncated] = useState(false);
  const [issueCount, setIssueCount] = useState(0);
  const [unreadIssueCount, setUnreadIssueCount] = useState(0);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    // This hook outlives wallet and store switches, so the previous store's orders go at once.
    setOrders([]); setPendingCount(0); setTruncated(false); setIssueCount(0); setUnreadIssueCount(0); setError(null);
    if (!scope || publicKey === null) { setIsLoading(false); return; }
    let cancelled = false;
    setIsLoading(true);
    (async () => {
      try {
        const res = await ownerFetch(publicKey, storeId ? `/api/store/orders?storeId=${encodeURIComponent(storeId)}` : '/api/store/orders');
        if (res.status === 401) window.dispatchEvent(new Event('sorocart-session-expired'));
        const data = await res.json().catch(() => ({}));
        if (cancelled) return;
        if (!res.ok || !Array.isArray(data.orders)) { setError(isAccountChanged(data) ? ACCOUNT_CHANGED_MESSAGE : "Couldn't load your orders."); return; }
        setOrders(data.orders);
        setPendingCount(typeof data.pendingCount === 'number' ? data.pendingCount : 0);
        setTruncated(data.truncated === true);
        setIssueCount(typeof data.issueCount === 'number' ? data.issueCount : 0);
        setUnreadIssueCount(typeof data.unreadIssueCount === 'number' ? data.unreadIssueCount : 0);
      } catch {
        if (!cancelled) setError("Couldn't load your orders.");
      } finally {
        if (!cancelled) setIsLoading(false);
      }
    })();
    return () => { cancelled = true; };
    // scope is publicKey and storeId.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [scope]);

  // The list changes only on confirmed success, and only if the wallet is still the same one.
  const change = async (number: number, action: 'fulfill' | 'cancel') => {
    if (!scope || publicKey === null || activeKey.current !== scope) return;
    const owner = scope;
    const res = await ownerFetch(publicKey, `/api/store/orders/${number}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(storeId ? { action, storeId } : { action }),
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

  const markIssueRead = useCallback((number: number) => {
    const before = ordersRef.current.find((o) => o.number === number)?.issue;
    if (!before?.unread) return;
    // The unread count covers only non-closed issues.
    if (before.status !== 'CLOSED') setUnreadIssueCount((n) => Math.max(0, n - 1));
    const read = { ...before, unread: false };
    ordersRef.current = ordersRef.current.map((o) => (o.number === number ? { ...o, issue: read } : o));
    setOrders((prev) => prev.map((o) => (o.number === number && o.issue ? { ...o, issue: { ...o.issue, unread: false } } : o)));
  }, []);

  return {
    orders, pendingCount, truncated, issueCount, unreadIssueCount, isLoading, error,
    fulfill: (n) => change(n, 'fulfill'), cancel: (n) => change(n, 'cancel'), markIssueRead,
  };
}
