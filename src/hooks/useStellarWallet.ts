import { useState } from 'react';
import { useAuthStore } from '@/store/authStore';

export function useStellarWallet() {
  const [isLoading, setIsLoading] = useState(false);
  const { setPublicKey, disconnect } = useAuthStore();

  const connectFreighter = async () => {
    setIsLoading(true);
    try {
      // 1. Try standard window.Freighter
      let freighter = (window as any).Freighter;

      // 2. Fallback: Some environments use a different injection method or require a specific check
      if (!freighter) {
        console.log('Freighter not found on window, checking for alternatives...');
        // In some cases, the extension is available via a different object or requires a refresh
        // but for Freighter, window.Freighter is the standard.
      }

      if (!freighter) {
        // Log all window keys to the console for the user to see if it's named something else
        console.log('Current window keys:', Object.keys(window));
        throw new Error('Freighter extension not detected. Please ensure it is installed and enabled for this site.');
      }

      // 3. Request address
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

  const handleDisconnect = () => {
    disconnect();
  };

  return { connectFreighter, handleDisconnect, isLoading };
}
