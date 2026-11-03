import { create } from 'zustand';
import { persist } from 'zustand/middleware';

interface AuthState {
  publicKey: string | null;
  isConnected: boolean;
  setPublicKey: (key: string | null) => void;
  disconnect: () => void;
}

export const useAuthStore = create<AuthState>()(
  persist(
    (set) => ({
      publicKey: null,
      isConnected: false,
      setPublicKey: (key) => set({ publicKey: key, isConnected: !!key }),
      disconnect: () => set({ publicKey: null, isConnected: false }),
    }),
    {
      name: 'sorocart-auth-storage',
      skipHydration: true,
    }
  )
);
