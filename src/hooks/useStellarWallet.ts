import { useState } from 'react';
import { useAuthStore } from '@/store/authStore';

export function useStellarWallet() {
  const [isLoading, setIsLoading] = useState(false);
  const { setPublicKey, disconnect } = useAuthStore();

  const connectFreighter = async () => {
    setIsLoading(true);
    try {
      // @ts-ignore - Freighter is injected into window
      if (typeof window !== 'undefined' && window.Freighter) {
        const result = await window.Freighter.identity().getAddress();
        setPublicKey(result);
        return result;
      } else {
        alert('Freighter wallet not found. Please install the extension!');
        throw new Error('Freighter wallet not found. Please install the extension.');
      }
    } catch (error: any) {
      console.error('Freighter connection failed:', error);
      alert(`Connection failed: ${error.message}`);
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
