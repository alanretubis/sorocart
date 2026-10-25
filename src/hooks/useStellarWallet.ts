import { useState } from 'react';
import { useAuthStore } from '@/store/authStore';

export function useStellarWallet() {
  const [isLoading, setIsLoading] = useState(false);
  const { setPublicKey, disconnect } = useAuthStore();

  const connectFreighter = async () => {
    setIsLoading(true);
    try {
      // The Freighter extension injects the 'Freighter' object into the window
      const freighter = (window as any).Freighter;

      if (!freighter) {
        throw new Error('Freighter extension not detected. Please ensure Freighter is installed and you are using a supported browser (Chrome/Brave/Firefox).');
      }

      // Request the address from the user's identity
      const address = await freighter.identity().getAddress();
      
      if (!address) {
        throw new Error('Failed to retrieve address from Freighter.');
      }

      setPublicKey(address);
      return address;
    } catch (error: any) {
      console.error('Freighter Connection Error:', error);
      // Friendly alert for the user
      alert(error.message || 'An unexpected error occurred while connecting to Freighter.');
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
