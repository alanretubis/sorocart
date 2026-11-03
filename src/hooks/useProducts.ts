import { useState, useEffect } from 'react';
import { ProductDTO } from '@/types/product';

export function useProducts(publicKey: string | null) {
  const [products, setProducts] = useState<ProductDTO[]>([]);
  const [isLoading, setIsLoading] = useState(true);

  useEffect(() => {
    if (!publicKey) {
      setIsLoading(false);
      return;
    }
    async function loadProducts() {
      try {
        const res = await fetch(`/api/store/products?publicKey=${publicKey}`);
        const data = await res.json();
        if (data.products) {
          setProducts(data.products);
        }
      } catch (e) {
        console.error('Failed to load products', e);
      } finally {
        setIsLoading(false);
      }
    }
    loadProducts();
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
