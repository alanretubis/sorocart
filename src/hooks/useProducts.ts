import { useState, useEffect } from 'react';
import { ProductDTO } from '@/types/product';

export interface UseProductsResult {
  products: ProductDTO[];
  isLoading: boolean;
  addProduct: (input: Omit<ProductDTO, 'id'>) => Promise<void>;
  removeProduct: (id: string) => Promise<void>;
}

// Call this ONCE per page (src/app/page.tsx) and pass the result down as
// props; separate calls hold separate state and will not see each other's
// adds/deletes.
export function useProducts(publicKey: string | null): UseProductsResult {
  const [products, setProducts] = useState<ProductDTO[]>([]);
  const [isLoading, setIsLoading] = useState(true);

  useEffect(() => {
    // This hook lives at page level and outlives wallet switches, so clear
    // the previous wallet's products whenever the key changes.
    setProducts([]);
    if (!publicKey) {
      setIsLoading(false);
      return;
    }
    let cancelled = false;
    setIsLoading(true);
    async function loadProducts() {
      try {
        const res = await fetch(`/api/store/products?publicKey=${publicKey}`);
        const data = await res.json();
        if (!cancelled && data.products) {
          setProducts(data.products);
        }
      } catch (e) {
        console.error('Failed to load products', e);
      } finally {
        if (!cancelled) setIsLoading(false);
      }
    }
    loadProducts();
    return () => {
      cancelled = true;
    };
  }, [publicKey]);

  const addProduct = async (input: Omit<ProductDTO, 'id'>) => {
    if (!publicKey) return;
    const res = await fetch('/api/store/products', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ publicKey, ...input }),
    });
    if (!res.ok) {
      const data = await res.json().catch(() => ({}));
      throw new Error(data.error || 'Failed to add product');
    }
    const data = await res.json();
    if (data.product) {
      setProducts((prev) => [...prev, data.product]);
    }
  };

  const removeProduct = async (id: string) => {
    const res = await fetch(`/api/store/products/${id}`, { method: 'DELETE' });
    if (!res.ok) {
      const data = await res.json().catch(() => ({}));
      throw new Error(data.error || 'Failed to remove product');
    }
    setProducts((prev) => prev.filter((p) => p.id !== id));
  };

  return { products, isLoading, addProduct, removeProduct };
}
