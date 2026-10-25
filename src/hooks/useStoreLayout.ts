import { useState, useEffect } from 'react';
import { StoreComponent } from '@/types/store';

export function useStoreLayout(publicKey: string) {
  const [components, setComponents] = useState<StoreComponent[]>([]);
  const [isLoading, setIsLoading] = useState(true);

  useEffect(() => {
    async function loadLayout() {
      try {
        const res = await fetch(`/api/store/layout?publicKey=${publicKey}`);
        const data = await res.json();
        if (data.layout) {
          setComponents(data.layout);
        } else {
          // Default layout for new users
          setComponents([
            { id: '1', type: 'HERO', props: { title: 'Welcome to my Store' }, position: 0 },
            { id: '2', type: 'PRODUCT_GRID', props: {}, position: 1 },
          ]);
        }
      } catch (e) {
        console.error('Failed to load layout', e);
      } finally {
        setIsLoading(false);
      }
    }
    loadLayout();
  }, [publicKey]);

  const saveLayout = async (newComponents: StoreComponent[]) => {
    try {
      await fetch('/api/store/layout', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          publicKey,
          layout: newComponents,
          theme: { primaryColor: '#3b82f6', fontFamily: 'Inter' }
        }),
      });
    } catch (e) {
      console.error('Failed to save layout', e);
    }
  };

  return { components, setComponents, saveLayout, isLoading };
}
