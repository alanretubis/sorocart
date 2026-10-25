import { useState } from 'react';
import { useAuthStore } from '@/store/authStore';

export function useStellarWallet() {
  const [isLoading, setIsLoading] = useState(false);
  const { setPublicKey, disconnect } = useAuthStore();

  const connectFreighter = async () => {
    setIsLoading(true);
    try {
      // Log window keys to help debug detection issues
      console.log('Available window objects:', Object.keys(window).filter(key => 
        key.toLowerCase().includes('stellar') || key.toLowerCase().includes('freighter')
      ));

      // Retry logic to allow for injection delay
      let freighter = (window as any).Freighter;
      let attempts = 0;
      while (!freighter && attempts < 5) {
        await new Promise(resolve => setTimeout(resolve, 100));
        freighter = (window as any).Freighter;
        attempts++;
      }

      if (freighter) {
        const result = await freighter.identity().getAddress();
        setPublicKey(result);
        return result;
      } else {
        alert('Freighter wallet not found. Please ensure the extension is installed and enabled.');
        throw new Error('Freighter wallet not found.');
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
