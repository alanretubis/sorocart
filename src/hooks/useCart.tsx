'use client';

import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import type { CartView } from '@/lib/shopper/cart';

export interface CartApi {
  cart: CartView | null;
  itemCount: number;
  add: (productId: string) => Promise<void>;
  setQuantity: (productId: string, quantity: number) => Promise<void>;
  refresh: () => Promise<void>;
  // The last read failed. With no cart yet, there is nothing to show but a retry.
  loadFailed: boolean;
  // The last failed change, and the product it was for, so a card shows only its own error.
  error: string | null;
  errorProductId: string | null;
  // The product being changed right now.
  busyId: string | null;
}

const CartContext = createContext<CartApi | null>(null);

// Null outside a provider: the builder canvas and the owner preview have no cart controls.
export const useCart = (): CartApi | null => useContext(CartContext);

const FAILED = "Couldn't update your cart. Please try again.";

export function CartProvider({ publicKey, children }: { publicKey: string; children: React.ReactNode }) {
  const [cart, setCart] = useState<CartView | null>(null);
  const [error, setError] = useState<{ message: string; productId: string | null } | null>(null);
  const [loadFailed, setLoadFailed] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  // Apply only the latest read, and discard reads that started before a successful write.
  const readVersion = useRef(0);

  const refresh = useCallback(async () => {
    const version = ++readVersion.current;
    try {
      const res = await fetch(`/api/shopper/cart?store=${encodeURIComponent(publicKey)}`);
      const data = await res.json();
      if (!res.ok || !data?.cart) throw new Error('Cart load failed');
      if (version !== readVersion.current) return;
      setCart(data.cart);
      setLoadFailed(false);
    } catch {
      if (version === readVersion.current) setLoadFailed(true);
    }
  }, [publicKey]);

  useEffect(() => { void refresh(); }, [refresh]);

  const send = useCallback(async (method: 'POST' | 'PATCH', productId: string, quantity: number) => {
    setBusyId(productId);
    setError(null);
    try {
      const res = await fetch('/api/shopper/cart/items', {
        method,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ store: publicKey, productId, quantity }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.cart) setError({ message: typeof data.error === 'string' ? data.error : FAILED, productId });
      else {
        readVersion.current += 1;
        setCart(data.cart);
        setLoadFailed(false);
      }
    } catch {
      setError({ message: FAILED, productId });
    } finally {
      setBusyId(null);
    }
  }, [publicKey]);

  // Changes are sent one at a time. A first-time visitor has no cart cookie until the first answer sets it,
  // so two changes sent together would each create a separate guest cart (and a signed-in shopper without a
  // cart would get two creates); answers could also arrive out of order and show a stale cart.
  const queue = useRef<Promise<void>>(Promise.resolve());
  const change = useCallback((method: 'POST' | 'PATCH', productId: string, quantity: number): Promise<void> => {
    const next = queue.current.then(() => send(method, productId, quantity));
    queue.current = next;
    return next;
  }, [send]);

  const value = useMemo<CartApi>(() => ({
    cart,
    itemCount: cart?.itemCount ?? 0,
    add: (productId) => change('POST', productId, 1),
    setQuantity: (productId, quantity) => change('PATCH', productId, quantity),
    refresh,
    loadFailed,
    error: error?.message ?? null,
    errorProductId: error?.productId ?? null,
    busyId,
  }), [cart, error, busyId, change, refresh, loadFailed]);

  return <CartContext.Provider value={value}>{children}</CartContext.Provider>;
}
