import { useState } from 'react';
import { useAuthStore } from '@/store/authStore';

export function useStellarWallet() {
  const [isLoading, setIsLoading] = useState(false);
  const { setPublicKey, disconnect, setMockPublicKey } = useAuthStore();

  const connectFreighter = async () => {
    setIsLoading(true);
    try {
      const freighter = (window as any).Freighter;

      if (!freighter) {
        throw new Error('Freighter extension not detected. Please ensure it is installed and enabled for this site.');
      }

      const address = await freighter.identity().getAddress();
      
      if (!address) {
        throw new Error('Freighter returned no address. Did you reject the request?');
      }

      setPublicKey(address);
      return address;
    } catch (error: any) {
      console.error('Freighter Connection Error:', error);
      alert(error.message || 'An unexpected error occurred.');
      throw error;
    } finally {
      setIsLoading(false);
    }
  };

  const connectMockWallet = () => {
    const MOCK_KEY = 'GABC1234567890EXAMPLEKEY1234567890';
    setMockPublicKey(MOCK_KEY);
  };

  const handleDisconnect = () => {
    disconnect();
  };

  return { connectFreighter, connectMockWallet, handleDisconnect, isLoading };
}
