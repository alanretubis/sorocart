import { useState, useEffect } from 'react';
import { StoreComponent, StoreTheme } from '@/types/store';

export function useStoreLayout(publicKey: string | null) {
  const [components, setComponents] = useState<StoreComponent[]>([]);
  const [theme, setTheme] = useState<StoreTheme>({
    primaryColor: '#3b82f6',
    backgroundColor: '#ffffff',
    textColor: '#1e293b',
    fontFamily: 'Inter',
  });
  const [isLoading, setIsLoading] = useState(true);

  useEffect(() => {
    if (!publicKey) {
      setIsLoading(false);
      return;
    }
    async function loadLayout() {
      try {
        const res = await fetch(`/api/store/layout?publicKey=${publicKey}`);
        const data = await res.json();
        if (data.layout) {
          setComponents(data.layout);
        } else {
          setComponents([
            { id: '1', type: 'HERO', props: { title: 'Welcome to my Store' }, position: 0 },
            { id: '2', type: 'PRODUCT_GRID', props: {}, position: 1 },
          ]);
        }
        if (data.theme) {
          setTheme(data.theme);
        }
      } catch (e) {
        console.error('Failed to load layout', e);
      } finally {
        setIsLoading(false);
      }
    }
    loadLayout();
  }, [publicKey]);

  const saveStore = async (newComponents: StoreComponent[], newTheme: StoreTheme) => {
    if (!publicKey) return;
    try {
      await fetch('/api/store/layout', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          publicKey,
          layout: newComponents,
          theme: newTheme,
        }),
      });
    } catch (e) {
      console.error('Failed to save store', e);
    }
  };

  return { components, setComponents, theme, setTheme, saveStore, isLoading };
}
