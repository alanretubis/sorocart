import { useState, useEffect, useRef } from 'react';
import { ProductDTO, ProductInput } from '@/types/product';
import { OFFLINE_STOREFRONT_HEADER, storefrontDataPath } from '@/pwa/storefront';
import { ACCOUNT_CHANGED_MESSAGE, isAccountChanged, ownerFetch } from '@/lib/ownerFetch';

export interface UseProductsResult {
  products: ProductDTO[];
  isLoading: boolean;
  isOffline: boolean;
  // The list could not be loaded, so it is unknown, not empty. `loadMessage` says why when the owner can act on it
  // (the session is another account's now).
  loadFailed: boolean;
  loadMessage: string | null;
  retryLoad: () => Promise<void>;
  addProduct: (input: ProductInput) => Promise<void>;
  updateProduct: (id: string, changes: Partial<ProductInput>) => Promise<void>;
  removeProduct: (id: string) => Promise<void>;
}

// The products list request. With a storeId (an owner page) the owner's read of that store; without one the
// public list of the store `key` names (the storefront passes its handle).
export function productsListPath(publicKey: string, storeId: string | null, offlineEnabled = false): string {
  return storeId ? `/api/store/products?storeId=${encodeURIComponent(storeId)}` : storefrontDataPath('products', publicKey, offlineEnabled);
}

// Call this ONCE per page (src/app/page.tsx) and pass the result down as
// props; separate calls hold separate state and will not see each other's
// adds/deletes. Owner pages pass the selected storeId; every request then names it. They pass null for an owner
// with no store yet: the list is empty, and the owner's key is never looked up as a public store. Storefronts
// leave storeId out.
export function useProducts(publicKey: string | null, offlineEnabled = false, storeId?: string | null): UseProductsResult {
  // Wallet and store together: state and responses belong to one store of one wallet.
  const scope = publicKey === null ? null : `${publicKey}|${storeId ?? ''}`;
  const activeKey = useRef(scope);
  activeKey.current = scope;
  const store = storeId ? { storeId } : {};
  const [products, setProducts] = useState<ProductDTO[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [offlineKey, setOfflineKey] = useState<string | null>(null);

  // The latest list request: an older one that answers late is dropped.
  const seq = useRef(0);
  const [loadFailed, setLoadFailed] = useState(false);
  const [loadMessage, setLoadMessage] = useState<string | null>(null);

  // Keeps the last failure until it answers, so a retry never looks like an empty list.
  const load = async (key: string) => {
    const n = ++seq.current;
    try {
      const path = productsListPath(key, storeId ?? null, offlineEnabled);
      // With a storeId it is the owner's read; a storefront's public list names no account.
      const res = await (storeId ? ownerFetch(key, path) : fetch(path));
      const data = await res.json().catch(() => null);
      if (n !== seq.current) return;
      if (storeId && res.status === 401) window.dispatchEvent(new Event('sorocart-session-expired'));
      if (res.ok && Array.isArray(data?.products)) {
        setProducts(data.products);
        setOfflineKey(res.headers?.get(OFFLINE_STOREFRONT_HEADER) === '1' ? scope : null);
        setLoadFailed(false);
      } else {
        setLoadFailed(true);
      }
      setLoadMessage(isAccountChanged(data) ? ACCOUNT_CHANGED_MESSAGE : null);
    } catch (e) {
      console.error('Failed to load products', e);
      if (n === seq.current) { setLoadFailed(true); setLoadMessage(null); }
    } finally {
      if (n === seq.current) setIsLoading(false);
    }
  };

  useEffect(() => {
    // This hook lives at page level and outlives wallet and store switches, so
    // clear the previous store's products whenever the key changes.
    setProducts([]);
    setOfflineKey(null);
    setLoadFailed(false);
    setLoadMessage(null);
    if (!publicKey || storeId === null) {
      setIsLoading(false);
      return;
    }
    setIsLoading(true);
    void load(publicKey);
    return () => { seq.current += 1; };
    // scope is publicKey and storeId.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [scope, offlineEnabled]);

  const retryLoad = async () => {
    if (publicKey && storeId !== null) await load(publicKey);
  };

  const addProduct = async (input: ProductInput) => {
    if (!scope || publicKey === null || activeKey.current !== scope) return;
    const owner = scope;
    const res = await ownerFetch(publicKey, '/api/store/products', {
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
    if (!scope || publicKey === null || activeKey.current !== scope) return;
    const owner = scope;
    const res = await ownerFetch(publicKey, `/api/store/products/${id}`, {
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
    if (!scope || publicKey === null || activeKey.current !== scope) return;
    const owner = scope;
    const res = await ownerFetch(publicKey, `/api/store/products/${id}`, storeId
      ? { method: 'DELETE', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(store) }
      : { method: 'DELETE' });
    if (!res.ok) {
      if (res.status === 401 && activeKey.current === owner) window.dispatchEvent(new Event('sorocart-session-expired'));
      const data = await res.json().catch(() => ({}));
      throw new Error(data.error || 'Failed to remove product');
    }
    if (activeKey.current === owner) setProducts((prev) => prev.filter((p) => p.id !== id));
  };

  return { products, isLoading, isOffline: scope !== null && scope === offlineKey, loadFailed, loadMessage, retryLoad, addProduct, updateProduct, removeProduct };
}
