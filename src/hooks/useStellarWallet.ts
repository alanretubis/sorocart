import { useState } from 'react';
import { useAuthStore } from '@/store/authStore';

export function useStellarWallet() {
  const [isLoading, setIsLoading] = useState(false);
  const { setPublicKey, disconnect } = useAuthStore();

  const connectFreighter = async () => {
    setIsLoading(true);
    try {
      // @ts-ignore - Freighter is injected into window
      if (window.Freighter) {
        const result = await window.Freighter.identity().getAddress();
        setPublicKey(result);
        return result;
      } else {
        throw new Error('Freighter wallet not found. Please install the extension.');
      }
    } catch (error) {
      console.error('Freighter connection failed:', error);
      throw error;
    } finally {
      setIsLoading(false);
    }
  };

  const handleDisconnect = () => {
    disconnect();
  };

  return { connectFreighter, handleDisconnect, isLoading };
}
