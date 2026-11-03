import { useState } from 'react';
import { isConnected, requestAccess } from '@stellar/freighter-api';
import { useAuthStore } from '@/store/authStore';

export function useStellarWallet() {
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const { setPublicKey, disconnect } = useAuthStore();

  const connectFreighter = async () => {
    setIsLoading(true);
    setError(null);
    try {
      const connectionResult = await isConnected();
      if (connectionResult.error) {
        throw new Error(connectionResult.error.message);
      }
      if (!connectionResult.isConnected) {
        throw new Error('Freighter wallet not found. Please install the extension.');
      }

      const accessResult = await requestAccess();
      if (accessResult.error) {
        throw new Error(accessResult.error.message);
      }

      setPublicKey(accessResult.address);
      return accessResult.address;
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Freighter connection failed.';
      console.error('Freighter connection failed:', err);
      setError(message);
      return null;
    } finally {
      setIsLoading(false);
    }
  };

  const handleDisconnect = () => {
    disconnect();
  };

  return { connectFreighter, handleDisconnect, isLoading, error };
}
