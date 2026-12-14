import { useState, useEffect, useRef } from 'react';
import { ProductDTO, ProductInput } from '@/types/product';
import { OFFLINE_STOREFRONT_HEADER, storefrontDataPath } from '@/pwa/storefront';

export interface UseProductsResult {
  products: ProductDTO[];
  isLoading: boolean;
  isOffline: boolean;
  addProduct: (input: ProductInput) => Promise<void>;
  updateProduct: (id: string, changes: Partial<ProductInput>) => Promise<void>;
  removeProduct: (id: string) => Promise<void>;
}

// The products list request. With a storeId (an owner page) the owner's read of that store; without one the
// public list of the store `key` names (the storefront passes its handle; a wallet is its first store).
export function productsListPath(publicKey: string, storeId: string | null, offlineEnabled = false): string {
  return storeId ? `/api/store/products?storeId=${encodeURIComponent(storeId)}` : storefrontDataPath('products', publicKey, offlineEnabled);
}

// Call this ONCE per page (src/app/page.tsx) and pass the result down as
// props; separate calls hold separate state and will not see each other's
// adds/deletes. Owner pages pass the selected storeId; every request then names it.
export function useProducts(publicKey: string | null, offlineEnabled = false, storeId: string | null = null): UseProductsResult {
  // Wallet and store together: state and responses belong to one store of one wallet.
  const scope = publicKey === null ? null : `${publicKey}|${storeId ?? ''}`;
  const activeKey = useRef(scope);
  activeKey.current = scope;
  const store = storeId ? { storeId } : {};
  const [products, setProducts] = useState<ProductDTO[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [offlineKey, setOfflineKey] = useState<string | null>(null);

  useEffect(() => {
    // This hook lives at page level and outlives wallet and store switches, so
    // clear the previous store's products whenever the key changes.
    setProducts([]);
    setOfflineKey(null);
    if (!publicKey) {
      setIsLoading(false);
      return;
    }
    let cancelled = false;
    setIsLoading(true);
    async function loadProducts(key: string) {
      try {
        const res = await fetch(productsListPath(key, storeId, offlineEnabled));
        const data = await res.json();
        if (!cancelled && data.products) {
          setProducts(data.products);
          setOfflineKey(res.headers?.get(OFFLINE_STOREFRONT_HEADER) === '1' ? scope : null);
        }
      } catch (e) {
        console.error('Failed to load products', e);
      } finally {
        if (!cancelled) setIsLoading(false);
      }
    }
    loadProducts(publicKey);
    return () => {
      cancelled = true;
    };
    // scope is publicKey and storeId.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [scope, offlineEnabled]);

  const addProduct = async (input: ProductInput) => {
    if (!scope || activeKey.current !== scope) return;
    const owner = scope;
    const res = await fetch('/api/store/products', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ publicKey, ...store, ...input }),
    });
    if (!res.ok) {
      if (res.status === 401 && activeKey.current === owner) window.dispatchEvent(new Event('sorocart-session-expired'));
      const data = await res.json().catch(() => ({}));
      throw new Error(data.error || 'Failed to add product');
    }
    const data = await res.json();
    if (data.product && activeKey.current === owner) {
      setProducts((prev) => [...prev, data.product]);
    }
  };

  // Sends only the changed fields; the list changes only on confirmed success.
  const updateProduct = async (id: string, changes: Partial<ProductInput>) => {
    if (!scope || activeKey.current !== scope) return;
    const owner = scope;
    const res = await fetch(`/api/store/products/${id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...changes, ...store }),
    });
    if (!res.ok) {
      if (res.status === 401 && activeKey.current === owner) window.dispatchEvent(new Event('sorocart-session-expired'));
      const data = await res.json().catch(() => ({}));
      throw new Error(data.error || 'Failed to update product');
    }
    const data = await res.json();
    if (data.product && activeKey.current === owner) {
      setProducts((prev) => prev.map((p) => (p.id === id ? data.product : p)));
    }
  };

  const removeProduct = async (id: string) => {
    if (!scope || activeKey.current !== scope) return;
    const owner = scope;
    const res = await fetch(`/api/store/products/${id}`, storeId
      ? { method: 'DELETE', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(store) }
      : { method: 'DELETE' });
    if (!res.ok) {
      if (res.status === 401 && activeKey.current === owner) window.dispatchEvent(new Event('sorocart-session-expired'));
      const data = await res.json().catch(() => ({}));
      throw new Error(data.error || 'Failed to remove product');
    }
    if (activeKey.current === owner) setProducts((prev) => prev.filter((p) => p.id !== id));
  };

  return { products, isLoading, isOffline: scope !== null && scope === offlineKey, addProduct, updateProduct, removeProduct };
}
